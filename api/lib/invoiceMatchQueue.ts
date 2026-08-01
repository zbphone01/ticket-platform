import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import { createMysqlConnection } from "../queries/connection";
import { runWithCrossAppDbHeavyLock } from "./crossAppDbHeavyLock";
import { processInvoiceMatchTask } from "./invoiceFlowService";

const POLL_INTERVAL_MS = 1_000;
const LEASE_MINUTES = 10;
const SYSTEM_RETRY_SECONDS = 30;
const MAX_SYSTEM_ATTEMPTS = 3;

type ClaimedTaskRow = RowDataPacket & {
  id: number;
  requestId: number;
  attemptCount: number;
  systemErrorCount: number;
};

type WorkerState = {
  started: boolean;
  running: boolean;
  processTask: typeof processInvoiceMatchTask;
  timer?: NodeJS.Timeout;
};

const globalWorkerState = globalThis as typeof globalThis & {
  __ticketInvoiceMatchWorker?: WorkerState;
};

function getWorkerState() {
  globalWorkerState.__ticketInvoiceMatchWorker ??= {
    started: false,
    running: false,
    processTask: processInvoiceMatchTask,
  };
  return globalWorkerState.__ticketInvoiceMatchWorker;
}

async function claimNextTask(leaseOwner: string) {
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      `UPDATE invoice_match_tasks
       SET status = 'queued',
           lease_owner = NULL,
           lease_expires_at = NULL,
           available_at = NOW(),
           last_error = '任务租约过期，已自动恢复'
       WHERE status = 'running'
         AND lease_expires_at IS NOT NULL
         AND lease_expires_at < NOW()`,
    );
    const [rows] = await connection.query<ClaimedTaskRow[]>(
      `SELECT
         id,
         request_id AS requestId,
         attempt_count AS attemptCount,
         system_error_count AS systemErrorCount
       FROM invoice_match_tasks
       WHERE status IN ('queued', 'retry_wait')
         AND available_at <= NOW()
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
      `UPDATE invoice_match_tasks
       SET status = 'running',
           attempt_count = attempt_count + 1,
           lease_owner = ?,
           lease_expires_at = DATE_ADD(NOW(), INTERVAL ? MINUTE),
           started_at = NOW(),
           finished_at = NULL
       WHERE id = ?`,
      [leaseOwner, LEASE_MINUTES, task.id],
    );
    await connection.commit();
    return {
      id: Number(task.id),
      requestId: Number(task.requestId),
      attemptCount: Number(task.attemptCount || 0) + 1,
      systemErrorCount: Number(task.systemErrorCount || 0),
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}

async function handleSystemFailure(task: NonNullable<Awaited<ReturnType<typeof claimNextTask>>>, error: unknown) {
  const message = error instanceof Error ? error.message : "流水匹配任务执行失败";
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const nextSystemErrorCount = task.systemErrorCount + 1;
    if (nextSystemErrorCount >= MAX_SYSTEM_ATTEMPTS) {
      await connection.execute(
        `UPDATE invoice_match_tasks
         SET status = 'failed',
             system_error_count = ?,
             lease_owner = NULL,
             lease_expires_at = NULL,
             last_error = ?,
             finished_at = NOW()
         WHERE id = ?`,
        [nextSystemErrorCount, message, task.id],
      );
      await connection.execute(
        `UPDATE invoice_requests
         SET status = 'match_failed',
             failure_code = 'MATCH_SYSTEM_ERROR',
             failure_message = ?
         WHERE id = ?
           AND status IN ('queued', 'matching', 'waiting_recognition')`,
        [`流水匹配连续失败：${message}`.slice(0, 500), task.requestId],
      );
      await connection.execute(
        `INSERT INTO invoice_status_events
           (request_id, from_status, to_status, actor_id, reason)
         VALUES (?, 'matching', 'match_failed', NULL, ?)`,
        [task.requestId, `流水匹配连续失败：${message}`.slice(0, 500)],
      );
    } else {
      await connection.execute(
        `UPDATE invoice_match_tasks
         SET status = 'retry_wait',
             system_error_count = ?,
             available_at = DATE_ADD(NOW(), INTERVAL ? SECOND),
             lease_owner = NULL,
             lease_expires_at = NULL,
             last_error = ?,
             finished_at = NOW()
         WHERE id = ?`,
        [nextSystemErrorCount, SYSTEM_RETRY_SECONDS, message.slice(0, 1000), task.id],
      );
      await connection.execute(
        `UPDATE invoice_requests
         SET status = 'queued',
             failure_code = 'MATCH_RETRYING',
             failure_message = '流水匹配暂时失败，系统正在重试'
         WHERE id = ?
           AND status IN ('queued', 'matching', 'waiting_recognition')`,
        [task.requestId],
      );
    }
    await connection.commit();
  } catch (updateError) {
    await connection.rollback();
    console.error("[InvoiceMatchQueue] 写入失败状态时再次失败:", updateError);
  } finally {
    await connection.end();
  }
}

async function pollQueue(leaseOwner: string) {
  const state = getWorkerState();
  if (state.running) return;
  state.running = true;
  try {
    while (true) {
      const task = await claimNextTask(leaseOwner);
      if (!task) break;
      try {
        await runWithCrossAppDbHeavyLock(
          "invoice-flow-lookup",
          () => state.processTask(task.id, task.requestId, task.attemptCount),
        );
      } catch (error) {
        console.error(`[InvoiceMatchQueue] request ${task.requestId} failed:`, error);
        await handleSystemFailure(task, error);
      }
    }
  } catch (error) {
    console.error("[InvoiceMatchQueue] 领取任务失败:", error);
  } finally {
    state.running = false;
  }
}

export function startInvoiceMatchWorker() {
  const state = getWorkerState();
  state.processTask = processInvoiceMatchTask;
  if (state.started) return;
  state.started = true;
  const leaseOwner = `ticket-${process.pid}-${randomUUID().slice(0, 8)}`;
  void pollQueue(leaseOwner);
  state.timer = setInterval(() => {
    void pollQueue(leaseOwner);
  }, POLL_INTERVAL_MS);
  state.timer.unref();
}
