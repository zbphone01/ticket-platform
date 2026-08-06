import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import { createMysqlConnection } from "../queries/connection";
import { getCrossAppDbHeavyLockNames, runWithCrossAppDbHeavyLock } from "./crossAppDbHeavyLock";
import { env } from "./env";
import { processInvoiceMatchTask } from "./invoiceFlowService";
import {
  getInvoiceLookupConsumerLockName,
  getInvoiceLookupExecutionMode,
} from "./invoiceLookupQueuePolicy";
import { getInvoiceRequestMethod, processInvoiceOrderMatchTask } from "./invoiceOrderService";

const FALLBACK_POLL_INTERVAL_MS = 60_000;
const MIN_SCHEDULE_DELAY_MS = 25;
const WORKER_SCHEDULER_VERSION = 3;
const LEASE_MINUTES = 10;
const SYSTEM_RETRY_SECONDS = 30;
const MAX_SYSTEM_ATTEMPTS = 3;

type ClaimedTaskRow = RowDataPacket & {
  id: number;
  requestId: number;
  attemptCount: number;
  systemErrorCount: number;
};

type NextWakeRow = RowDataPacket & {
  delayMs: string | number | null;
};

type ProcessTask = (taskId: number, requestId: number, attemptCount: number) => Promise<void>;

type WorkerState = {
  started: boolean;
  running: boolean;
  wakeRequested: boolean;
  recognitionWaitTasksSuspended: boolean;
  processTask: ProcessTask;
  schedulerVersion: number;
  leaseOwner?: string;
  timer?: NodeJS.Timeout;
};

const globalWorkerState = globalThis as typeof globalThis & {
  __ticketInvoiceMatchWorker?: WorkerState;
};

async function processInvoiceLookupTask(taskId: number, requestId: number, attemptCount: number) {
  const method = await getInvoiceRequestMethod(requestId);
  if (method && getInvoiceLookupExecutionMode(method) === "segmented") {
    await processInvoiceOrderMatchTask(taskId, requestId);
    return;
  }
  if (method !== "bank_flow") throw new Error("开票申请不存在或开票方式无效");
  await runWithCrossAppDbHeavyLock(
    "invoice-flow-lookup",
    () => processInvoiceMatchTask(taskId, requestId, attemptCount),
  );
}

function getWorkerState() {
  globalWorkerState.__ticketInvoiceMatchWorker ??= {
    started: false,
    running: false,
    wakeRequested: false,
    recognitionWaitTasksSuspended: false,
    processTask: processInvoiceLookupTask,
    schedulerVersion: WORKER_SCHEDULER_VERSION,
  };
  return globalWorkerState.__ticketInvoiceMatchWorker;
}

async function runAsInvoiceLookupConsumer(run: () => Promise<void>) {
  if (!env.databaseUrl) throw new Error("DATABASE_URL 未配置，无法启动开票查找队列");
  const connection = await createMysqlConnection();
  const consumerLockName = getInvoiceLookupConsumerLockName(
    getCrossAppDbHeavyLockNames(env.databaseUrl).shared,
  );
  let acquired = false;
  try {
    const [rows] = await connection.query<Array<RowDataPacket & { lockResult: number | null }>>(
      "SELECT GET_LOCK(?, 0) AS lockResult",
      [consumerLockName],
    );
    acquired = Number(rows[0]?.lockResult) === 1;
    if (!acquired) return false;
    await run();
    return true;
  } finally {
    if (acquired) {
      try {
        await connection.query("SELECT RELEASE_LOCK(?) AS lockResult", [consumerLockName]);
      } catch (error) {
        console.error("[InvoiceMatchQueue] 释放查找队列消费者锁失败:", error);
      }
    }
    await connection.end();
  }
}

async function getNextPollDelayMs() {
  const connection = await createMysqlConnection();
  try {
    const [rows] = await connection.query<NextWakeRow[]>(
      `SELECT
         TIMESTAMPDIFF(MICROSECOND, NOW(), MIN(scheduled.next_at)) / 1000 AS delayMs
       FROM (
         SELECT task.available_at AS next_at
         FROM invoice_match_tasks task
         INNER JOIN invoice_requests request ON request.id = task.request_id
         WHERE task.status IN ('queued', 'retry_wait')
           AND NOT (
             request.invoice_method = 'bank_flow'
             AND request.status = 'waiting_recognition'
           )
         UNION ALL
         SELECT task.lease_expires_at AS next_at
         FROM invoice_match_tasks task
         INNER JOIN invoice_requests request ON request.id = task.request_id
         WHERE task.status = 'running'
           AND task.lease_expires_at IS NOT NULL
           AND NOT (
             request.invoice_method = 'bank_flow'
             AND request.status = 'waiting_recognition'
           )
       ) scheduled`,
    );
    const delayMs = rows[0]?.delayMs;
    if (delayMs === null || delayMs === undefined) return FALLBACK_POLL_INTERVAL_MS;
    return Math.min(
      FALLBACK_POLL_INTERVAL_MS,
      Math.max(MIN_SCHEDULE_DELAY_MS, Math.ceil(Number(delayMs) || 0)),
    );
  } finally {
    await connection.end();
  }
}

async function suspendAutomaticRecognitionRechecks() {
  const connection = await createMysqlConnection();
  try {
    await connection.execute(
      `UPDATE invoice_match_tasks task
       INNER JOIN invoice_requests request ON request.id = task.request_id
       SET task.status = 'succeeded',
           task.available_at = NOW(),
           task.lease_owner = NULL,
           task.lease_expires_at = NULL,
           task.last_error = '等待申请人手动复查认账状态',
           task.finished_at = NOW()
       WHERE request.invoice_method = 'bank_flow'
         AND request.status = 'waiting_recognition'
         AND task.status IN ('queued', 'retry_wait')`,
    );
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

async function claimNextTask(leaseOwner: string) {
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      `UPDATE invoice_match_tasks task
       INNER JOIN invoice_requests request ON request.id = task.request_id
       SET task.status = CASE
             WHEN request.invoice_method = 'bank_flow'
               AND request.status = 'waiting_recognition'
             THEN 'succeeded'
             ELSE 'queued'
           END,
           task.lease_owner = NULL,
           task.lease_expires_at = NULL,
           task.last_error = CASE
             WHEN request.invoice_method = 'bank_flow'
               AND request.status = 'waiting_recognition'
             THEN '等待申请人手动复查认账状态'
             ELSE '任务租约过期，已自动恢复'
           END,
           task.finished_at = CASE
             WHEN request.invoice_method = 'bank_flow'
               AND request.status = 'waiting_recognition'
             THEN NOW()
             ELSE task.finished_at
           END
       WHERE task.status = 'running'
         AND task.lease_expires_at IS NOT NULL
         AND task.lease_expires_at < NOW()`,
    );
    const [rows] = await connection.query<ClaimedTaskRow[]>(
      `SELECT
         task.id,
         task.request_id AS requestId,
         task.attempt_count AS attemptCount,
         task.system_error_count AS systemErrorCount
       FROM invoice_match_tasks task
       INNER JOIN invoice_requests request ON request.id = task.request_id
       WHERE task.status IN ('queued', 'retry_wait')
         AND task.available_at <= NOW()
         AND NOT (
           request.invoice_method = 'bank_flow'
           AND request.status = 'waiting_recognition'
         )
       ORDER BY task.available_at, task.id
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
  const message = error instanceof Error ? error.message : "开票查找任务执行失败";
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const nextSystemErrorCount = task.systemErrorCount + 1;
    if (nextSystemErrorCount >= MAX_SYSTEM_ATTEMPTS) {
      const [requestRows] = await connection.query<Array<RowDataPacket & { status: string }>>(
        `SELECT status
         FROM invoice_requests
         WHERE id = ? AND status IN ('queued', 'matching', 'waiting_recognition')
         LIMIT 1
         FOR UPDATE`,
        [task.requestId],
      );
      const requestStatus = requestRows[0]?.status;
      await connection.execute(
        `UPDATE invoice_match_tasks
         SET status = 'failed',
             system_error_count = ?,
             lease_owner = NULL,
             lease_expires_at = NULL,
             last_error = ?,
             finished_at = NOW()
         WHERE id = ?`,
        [nextSystemErrorCount, message.slice(0, 1000), task.id],
      );
      await connection.execute(
        `UPDATE invoice_requests
         SET status = 'match_failed',
             failure_code = 'MATCH_SYSTEM_ERROR',
             failure_message = ?
         WHERE id = ?
           AND status IN ('queued', 'matching', 'waiting_recognition')`,
        [`开票查找连续失败：${message}`.slice(0, 500), task.requestId],
      );
      if (requestStatus) {
        await connection.execute(
          `INSERT INTO invoice_status_events
             (request_id, from_status, to_status, actor_id, reason)
           VALUES (?, ?, 'match_failed', NULL, ?)`,
          [task.requestId, requestStatus, `开票查找连续失败：${message}`.slice(0, 500)],
        );
      }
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
         SET failure_code = 'MATCH_RETRYING',
             failure_message = '开票查找暂时失败，系统正在重试'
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
  if (state.running) {
    state.wakeRequested = true;
    return;
  }
  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = undefined;
  }
  state.running = true;
  state.wakeRequested = false;
  let nextPollDelayMs = FALLBACK_POLL_INTERVAL_MS;
  try {
    if (!state.recognitionWaitTasksSuspended) {
      await suspendAutomaticRecognitionRechecks();
      state.recognitionWaitTasksSuspended = true;
    }
    const acquired = await runAsInvoiceLookupConsumer(async () => {
      while (true) {
        const task = await claimNextTask(leaseOwner);
        if (!task) break;
        try {
          await state.processTask(task.id, task.requestId, task.attemptCount);
        } catch (error) {
          console.error(`[InvoiceMatchQueue] request ${task.requestId} failed:`, error);
          await handleSystemFailure(task, error);
        }
      }
    });
    if (acquired) nextPollDelayMs = await getNextPollDelayMs();
  } catch (error) {
    console.error("[InvoiceMatchQueue] 领取任务失败:", error);
  } finally {
    state.running = false;
    const wakeImmediately = state.wakeRequested;
    state.wakeRequested = false;
    schedulePoll(leaseOwner, wakeImmediately ? 0 : nextPollDelayMs);
  }
}

export function wakeInvoiceMatchWorker() {
  const state = getWorkerState();
  if (!state.started || !state.leaseOwner) return;
  state.wakeRequested = true;
  if (state.running) return;
  schedulePoll(state.leaseOwner, 0);
}

export function startInvoiceMatchWorker() {
  const state = getWorkerState();
  state.processTask = processInvoiceLookupTask;
  if (state.schedulerVersion !== WORKER_SCHEDULER_VERSION) {
    if (state.timer) clearInterval(state.timer);
    state.timer = undefined;
    state.started = false;
    state.recognitionWaitTasksSuspended = false;
    state.schedulerVersion = WORKER_SCHEDULER_VERSION;
  }
  if (state.started) return;
  state.started = true;
  const leaseOwner = `ticket-${process.pid}-${randomUUID().slice(0, 8)}`;
  state.leaseOwner = leaseOwner;
  void pollQueue(leaseOwner);
  schedulePoll(leaseOwner, FALLBACK_POLL_INTERVAL_MS);
}
