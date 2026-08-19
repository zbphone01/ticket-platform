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

type ClaimedTask = { id: number; systemErrorCount: number };
type WorkerState = {
  started: boolean;
  running: boolean;
  wakeRequested: boolean;
  processTask: typeof processRefundLookupTask;
  leaseOwner?: string;
  timer?: NodeJS.Timeout;
};

const workerGlobal = globalThis as typeof globalThis & { __ticketRefundLookupWorker?: WorkerState };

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
  const lockName = getInvoiceRefundLookupConsumerLockName(getCrossAppDbHeavyLockNames(env.databaseUrl).shared);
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
      `UPDATE invoice_refund_tasks
       SET queue_status = 'queued', lease_owner = NULL, lease_expires_at = NULL,
           last_error = '任务租约过期，已自动恢复'
       WHERE status = 'queued' AND queue_status = 'running'
         AND lease_expires_at IS NOT NULL AND lease_expires_at < NOW()`,
    );
    const [rows] = await connection.query<Array<RowDataPacket & {
      id: number;
      systemErrorCount: number;
    }>>(
      `SELECT id, system_error_count AS systemErrorCount
       FROM invoice_refund_tasks
       WHERE status = 'queued' AND queue_status IN ('queued', 'retry_wait') AND available_at <= NOW()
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
      `UPDATE invoice_refund_tasks
       SET queue_status = 'running', attempt_count = attempt_count + 1,
           lease_owner = ?, lease_expires_at = DATE_ADD(NOW(), INTERVAL ? MINUTE),
           queue_started_at = NOW(), queue_finished_at = NULL
       WHERE id = ?`,
      [leaseOwner, LEASE_MINUTES, task.id],
    );
    await connection.commit();
    return { id: Number(task.id), systemErrorCount: Number(task.systemErrorCount || 0) };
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
    const nextCount = task.systemErrorCount + 1;
    if (nextCount >= MAX_SYSTEM_ATTEMPTS) {
      await connection.execute(
        `UPDATE invoice_refund_tasks
         SET status = 'match_failed', queue_status = 'failed', system_error_count = ?,
             failure_code = 'MATCH_SYSTEM_ERROR', failure_message = ?,
             last_operator_account = 'system', last_operated_at = NOW(),
             lease_owner = NULL, lease_expires_at = NULL, last_error = ?, queue_finished_at = NOW()
         WHERE id = ? AND status = 'queued'`,
        [nextCount, `退款查找连续失败：${message}`.slice(0, 500), message.slice(0, 1000), task.id],
      );
    } else {
      await connection.execute(
        `UPDATE invoice_refund_tasks
         SET queue_status = 'retry_wait', system_error_count = ?,
             available_at = DATE_ADD(NOW(), INTERVAL ? SECOND),
             lease_owner = NULL, lease_expires_at = NULL, last_error = ?, queue_finished_at = NOW()
         WHERE id = ? AND status = 'queued'`,
        [nextCount, RETRY_SECONDS, message.slice(0, 1000), task.id],
      );
    }
  } catch (updateError) {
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
          await state.processTask(task.id);
        } catch (error) {
          console.error(`[RefundLookupQueue] task ${task.id} failed:`, error);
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
