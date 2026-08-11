import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import { createMysqlConnection } from "../queries/connection";
import { getCrossAppDbHeavyLockNames } from "./crossAppDbHeavyLock";
import { env } from "./env";
import { getInvoiceRefundLookupConsumerLockName } from "./invoiceLookupQueuePolicy";
import { processRefundLookupTask } from "./refundService";

const FALLBACK_POLL_INTERVAL_MS = 60_000;
const LEASE_MINUTES = 10;
const RETRY_SECONDS = 30;
const MAX_SYSTEM_ATTEMPTS = 3;

type ClaimedTask = {
  id: number;
  requestId: number;
  systemErrorCount: number;
};

type WorkerState = {
  started: boolean;
  running: boolean;
  wakeRequested: boolean;
  processTask: typeof processRefundLookupTask;
  leaseOwner?: string;
  timer?: NodeJS.Timeout;
};

const workerGlobal = globalThis as typeof globalThis & {
  __ticketRefundLookupWorker?: WorkerState;
};

function getWorkerState() {
  workerGlobal.__ticketRefundLookupWorker ??= {
    started: false,
    running: false,
    wakeRequested: false,
    processTask: processRefundLookupTask,
  };
  workerGlobal.__ticketRefundLookupWorker.processTask = processRefundLookupTask;
  return workerGlobal.__ticketRefundLookupWorker;
}

async function runAsConsumer(run: () => Promise<void>) {
  if (!env.databaseUrl) throw new Error("DATABASE_URL 未配置，无法启动退款查找队列");
  const connection = await createMysqlConnection();
  const lockName = getInvoiceRefundLookupConsumerLockName(
    getCrossAppDbHeavyLockNames(env.databaseUrl).shared,
  );
  let acquired = false;
  try {
    const [rows] = await connection.query<Array<RowDataPacket & { lockResult: number | null }>>(
      "SELECT GET_LOCK(?, 0) AS lockResult",
      [lockName],
    );
    acquired = Number(rows[0]?.lockResult) === 1;
    if (!acquired) return false;
    await run();
    return true;
  } finally {
    if (acquired) {
      try {
        await connection.query("SELECT RELEASE_LOCK(?) AS lockResult", [lockName]);
      } catch (error) {
        console.error("[RefundLookupQueue] 释放消费者锁失败:", error);
      }
    }
    await connection.end();
  }
}

async function claimNextTask(leaseOwner: string): Promise<ClaimedTask | null> {
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      `UPDATE invoice_refund_lookup_tasks
       SET status = 'queued', lease_owner = NULL, lease_expires_at = NULL,
           last_error = '任务租约过期，已自动恢复'
       WHERE status = 'running' AND lease_expires_at IS NOT NULL AND lease_expires_at < NOW()`,
    );
    const [rows] = await connection.query<Array<RowDataPacket & {
      id: number;
      requestId: number;
      systemErrorCount: number;
    }>>(
      `SELECT id, request_id AS requestId, system_error_count AS systemErrorCount
       FROM invoice_refund_lookup_tasks
       WHERE status IN ('queued', 'retry_wait') AND available_at <= NOW()
       ORDER BY available_at, id
       LIMIT 1
       FOR UPDATE SKIP LOCKED`,
    );
    const task = rows[0];
    if (!task) {
      await connection.commit();
      return null;
    }
    await connection.execute(
      `UPDATE invoice_refund_lookup_tasks
       SET status = 'running', attempt_count = attempt_count + 1,
           lease_owner = ?, lease_expires_at = DATE_ADD(NOW(), INTERVAL ? MINUTE),
           started_at = NOW(), finished_at = NULL
       WHERE id = ?`,
      [leaseOwner, LEASE_MINUTES, task.id],
    );
    await connection.commit();
    return {
      id: Number(task.id),
      requestId: Number(task.requestId),
      systemErrorCount: Number(task.systemErrorCount || 0),
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}

async function handleFailure(task: ClaimedTask, error: unknown) {
  const message = error instanceof Error ? error.message : "退款红冲查找任务执行失败";
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const nextCount = task.systemErrorCount + 1;
    if (nextCount >= MAX_SYSTEM_ATTEMPTS) {
      const [requestRows] = await connection.query<Array<RowDataPacket & { status: string }>>(
        `SELECT status FROM invoice_refund_requests
         WHERE id = ? AND status = 'queued' LIMIT 1 FOR UPDATE`,
        [task.requestId],
      );
      await connection.execute(
        `UPDATE invoice_refund_lookup_tasks
         SET status = 'failed', system_error_count = ?, lease_owner = NULL,
             lease_expires_at = NULL, last_error = ?, finished_at = NOW()
         WHERE id = ?`,
        [nextCount, message.slice(0, 1000), task.id],
      );
      await connection.execute(
        `UPDATE invoice_refund_requests
         SET status = 'match_failed', failure_code = 'MATCH_SYSTEM_ERROR', failure_message = ?,
             last_operator_account = 'system', last_operated_at = NOW()
         WHERE id = ? AND status = 'queued'`,
        [`退款查找连续失败：${message}`.slice(0, 500), task.requestId],
      );
      if (requestRows[0]) {
        await connection.execute(
          `INSERT INTO invoice_refund_status_events
             (request_id, from_status, to_status, actor_id, actor_account, reason)
           VALUES (?, ?, 'match_failed', NULL, 'system', ?)`,
          [task.requestId, requestRows[0].status, `退款查找连续失败：${message}`.slice(0, 500)],
        );
      }
    } else {
      await connection.execute(
        `UPDATE invoice_refund_lookup_tasks
         SET status = 'retry_wait', system_error_count = ?,
             available_at = DATE_ADD(NOW(), INTERVAL ? SECOND), lease_owner = NULL,
             lease_expires_at = NULL, last_error = ?, finished_at = NOW()
         WHERE id = ?`,
        [nextCount, RETRY_SECONDS, message.slice(0, 1000), task.id],
      );
    }
    await connection.commit();
  } catch (updateError) {
    await connection.rollback();
    console.error("[RefundLookupQueue] 写入失败状态时再次失败:", updateError);
  } finally {
    await connection.end();
  }
}

function schedulePoll(leaseOwner: string, delayMs: number) {
  const state = getWorkerState();
  if (state.timer) clearTimeout(state.timer);
  state.timer = setTimeout(() => {
    state.timer = undefined;
    void pollQueue(leaseOwner);
  }, Math.max(0, delayMs));
  state.timer.unref();
}

async function pollQueue(leaseOwner: string) {
  const state = getWorkerState();
  if (state.running) {
    state.wakeRequested = true;
    return;
  }
  state.running = true;
  state.wakeRequested = false;
  try {
    await runAsConsumer(async () => {
      while (true) {
        const task = await claimNextTask(leaseOwner);
        if (!task) break;
        try {
          await state.processTask(task.id, task.requestId);
        } catch (error) {
          console.error(`[RefundLookupQueue] request ${task.requestId} failed:`, error);
          await handleFailure(task, error);
        }
      }
    });
  } catch (error) {
    console.error("[RefundLookupQueue] 领取任务失败:", error);
  } finally {
    state.running = false;
    const immediate = state.wakeRequested;
    state.wakeRequested = false;
    schedulePoll(leaseOwner, immediate ? 0 : FALLBACK_POLL_INTERVAL_MS);
  }
}

export function wakeRefundLookupWorker() {
  const state = getWorkerState();
  if (!state.started || !state.leaseOwner) return;
  state.wakeRequested = true;
  if (!state.running) schedulePoll(state.leaseOwner, 0);
}

export function startRefundLookupWorker() {
  const state = getWorkerState();
  if (state.started) return;
  state.started = true;
  state.leaseOwner = `ticket-refund-${process.pid}-${randomUUID().slice(0, 8)}`;
  void pollQueue(state.leaseOwner);
}
