import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import { createMysqlConnection } from "../queries/connection";
import { getCrossAppDbHeavyLockNames } from "./crossAppDbHeavyLock";
import { env } from "./env";
import { getInvoiceOrderLookupConsumerLockName } from "./invoiceLookupQueuePolicy";
import { archiveExpiredInvoiceOrderClaims } from "./invoiceOrderClaimArchive";
import { processInvoiceOrderMatchTask } from "./invoiceOrderService";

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
  leaseOwner?: string;
  timer?: NodeJS.Timeout;
};

const workerGlobal = globalThis as typeof globalThis & {
  __ticketInvoiceOrderLookupWorker?: WorkerState;
};

function getWorkerState() {
  workerGlobal.__ticketInvoiceOrderLookupWorker ??= {
    started: false,
    running: false,
    wakeRequested: false,
  };
  return workerGlobal.__ticketInvoiceOrderLookupWorker;
}

async function runAsConsumer(run: () => Promise<void>) {
  if (!env.databaseUrl) throw new Error("DATABASE_URL 未配置，无法启动订单查找队列");
  const connection = await createMysqlConnection();
  const lockName = getInvoiceOrderLookupConsumerLockName(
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
        console.error("[InvoiceOrderLookupQueue] 释放消费者锁失败:", error);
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
      `UPDATE invoice_order_lookup_tasks
       SET status = 'queued', stage = 'claim_lookup', lease_owner = NULL, lease_expires_at = NULL,
           last_error = '任务租约过期，已自动恢复'
       WHERE status = 'running' AND lease_expires_at IS NOT NULL AND lease_expires_at < NOW()`,
    );
    const [rows] = await connection.query<Array<RowDataPacket & {
      id: number;
      requestId: number;
      systemErrorCount: number;
    }>>(
      `SELECT id, request_id AS requestId, system_error_count AS systemErrorCount
       FROM invoice_order_lookup_tasks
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
      `UPDATE invoice_order_lookup_tasks
       SET status = 'running', stage = 'claim_lookup', attempt_count = attempt_count + 1,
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
  const message = error instanceof Error ? error.message : "订单查找任务执行失败";
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const nextCount = task.systemErrorCount + 1;
    if (nextCount >= MAX_SYSTEM_ATTEMPTS) {
      const [requests] = await connection.query<Array<RowDataPacket & { status: string }>>(
        `SELECT status FROM invoice_requests
         WHERE id = ? AND status IN ('queued', 'matching') LIMIT 1 FOR UPDATE`,
        [task.requestId],
      );
      await connection.execute(
        `UPDATE invoice_order_lookup_tasks
         SET status = 'failed', system_error_count = ?, lease_owner = NULL,
             lease_expires_at = NULL, last_error = ?, finished_at = NOW()
         WHERE id = ?`,
        [nextCount, message.slice(0, 1000), task.id],
      );
      await connection.execute(
        `UPDATE invoice_requests
         SET status = 'match_failed', failure_code = 'MATCH_SYSTEM_ERROR', failure_message = ?
         WHERE id = ? AND status IN ('queued', 'matching')`,
        [`订单查找连续失败：${message}`.slice(0, 500), task.requestId],
      );
      if (requests[0]) {
        await connection.execute(
          `INSERT INTO invoice_status_events
             (request_id, from_status, to_status, actor_id, reason)
           VALUES (?, ?, 'match_failed', NULL, ?)`,
          [task.requestId, requests[0].status, `订单查找连续失败：${message}`.slice(0, 500)],
        );
      }
    } else {
      await connection.execute(
        `UPDATE invoice_order_lookup_tasks
         SET status = 'retry_wait', stage = 'claim_lookup', system_error_count = ?,
             available_at = DATE_ADD(NOW(), INTERVAL ? SECOND), lease_owner = NULL,
             lease_expires_at = NULL, last_error = ?, finished_at = NOW()
         WHERE id = ?`,
        [nextCount, RETRY_SECONDS, message.slice(0, 1000), task.id],
      );
      await connection.execute(
        `UPDATE invoice_requests
         SET failure_code = 'MATCH_RETRYING', failure_message = '订单查找暂时失败，系统正在重试'
         WHERE id = ? AND status IN ('queued', 'matching')`,
        [task.requestId],
      );
    }
    await connection.commit();
  } catch (updateError) {
    await connection.rollback();
    console.error("[InvoiceOrderLookupQueue] 写入失败状态时再次失败:", updateError);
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
      await archiveExpiredInvoiceOrderClaims();
      while (true) {
        const task = await claimNextTask(leaseOwner);
        if (!task) break;
        try {
          await processInvoiceOrderMatchTask(task.id, task.requestId);
        } catch (error) {
          console.error(`[InvoiceOrderLookupQueue] request ${task.requestId} failed:`, error);
          await handleFailure(task, error);
        }
      }
    });
  } catch (error) {
    console.error("[InvoiceOrderLookupQueue] 领取任务失败:", error);
  } finally {
    state.running = false;
    const immediate = state.wakeRequested;
    state.wakeRequested = false;
    schedulePoll(leaseOwner, immediate ? 0 : FALLBACK_POLL_INTERVAL_MS);
  }
}

export function wakeInvoiceOrderLookupWorker() {
  const state = getWorkerState();
  if (!state.started || !state.leaseOwner) return;
  state.wakeRequested = true;
  if (!state.running) schedulePoll(state.leaseOwner, 0);
}

export function startInvoiceOrderLookupWorker() {
  const state = getWorkerState();
  if (state.started) return;
  state.started = true;
  state.leaseOwner = `ticket-order-${process.pid}-${randomUUID().slice(0, 8)}`;
  void pollQueue(state.leaseOwner);
}
