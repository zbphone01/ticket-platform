import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { createMysqlConnection } from "../queries/connection";
import { runWithCrossAppDbHeavyLock } from "./crossAppDbHeavyLock";
import { getInvoiceOrderRequestDetail, getInvoiceRequestMethod } from "./invoiceOrderService";
import { normalizeInvoiceOrderInputs } from "./invoiceOrderIdentifiers";
import {
  classifyRefundLookupCandidates,
  isRefundInvoiceClaimTable,
  planRefundClaimActions,
} from "./refundLookupDecision";

export type RefundTaskStatus =
  | "queued"
  | "pending_confirmation"
  | "pending_review"
  | "partially_red_flushed"
  | "red_flushed"
  | "match_failed";
type RefundQueueStatus = "queued" | "running" | "retry_wait" | "succeeded" | "failed";
type RefundResultStatus = "pending_review" | "red_flushed";

type RefundTaskRow = RowDataPacket & {
  id: number;
  idempotencyKey: string;
  inputOrderNos: unknown;
  inputCount: number;
  lookupResults: unknown;
  applicantId: number;
  applicantAccount: string;
  status: RefundTaskStatus;
  failureCode: string | null;
  failureMessage: string | null;
  lastOperatorAccount: string;
  lastOperatedAt: string;
  queueStatus: RefundQueueStatus;
  attemptCount: number;
  systemErrorCount: number;
  lastError: string | null;
  submittedAt: string;
  lookupCompletedAt: string | null;
  confirmedAt: string | null;
};

type RefundResultRow = RowDataPacket & {
  id: number;
  taskId: number;
  invoiceRequestId: number;
  invoiceNo: string;
  invoiceAmount: string;
  refundedOrderCount: number;
  refundedAmount: string;
  releasedOrderCount: number;
  releasedAmount: string;
  status: RefundResultStatus;
  reviewerId: number | null;
  reviewerAccount: string | null;
  reviewedAt: string | null;
  redFlushedAt: string | null;
  createdAt: string;
};

type RefundOrderRow = RowDataPacket & {
  id: number;
  resultId: number;
  originalAllocationId: number;
  sourceType: string;
  billDetailId: number;
  partitionDate: string;
  matchedInputOrderNos: unknown;
  orderNo: string | null;
  otherOrderNo1: string | null;
  otherOrderNo2: string | null;
  refundedAmount: string;
  identifierSnapshot: unknown;
  recognitionProjectSnapshot: unknown;
};

type RefundOperationRow = RowDataPacket & {
  id: number;
  taskId: number;
  resultId: number | null;
  action: "submitted" | "confirmed" | "approved";
  actorId: number | null;
  actorAccount: string;
  details: unknown;
  createdAt: string;
};

type RefundLookupCandidate = {
  key: string;
  sourceType: string;
  billDetailId: number;
  invoiceRequestId: number;
  allocationId: number;
  partitionDate: string;
  invoiceNo: string;
  invoiceAmount: number;
  refundedAmount: number;
  orderNo: string | null;
  otherOrderNo1: string | null;
  otherOrderNo2: string | null;
  existingRefundResultId: number | null;
};

export type RefundLookupResult = {
  inputOrderNo: string;
  status: "matched" | "ambiguous" | "not_found" | "unavailable";
  candidates: RefundLookupCandidate[];
};

export type RefundConfirmationSelection = {
  inputOrderNo: string;
  sourceType: string;
  billDetailId: number;
};

type InvoiceRow = RowDataPacket & {
  id: number;
  invoiceNo: string | null;
  invoiceAmount: string;
  status: string;
  invoiceMethod: string;
};

type AllocationRow = RowDataPacket & {
  id: number;
  requestId: number;
  sourceType: string;
  billDetailId: number;
  partitionDate: string;
  status: string;
  invoicedAmount: string;
  identifierSnapshot: unknown;
  recognitionProjectSnapshot: unknown;
};

type ClaimRow = RowDataPacket & {
  sourceType: string;
  billDetailId: number;
  requestId: number;
  allocationId: number;
  status: "invoiced" | "refunded";
  tableName: string;
};

type ClaimSourceRow = RowDataPacket & {
  sourceType: string;
  billDetailId: number;
  requestId: number;
  allocationId: number;
  status: "invoiced" | "refunded";
};

type CreateRefundInput = {
  idempotencyKey: string;
  orderNos: string[];
  applicantId: number;
  applicantAccount: string;
};

const REFUND_LOOKUP_CANDIDATE_LIMIT = 5_000;

const TASK_SELECT = `
  id,
  idempotency_key AS idempotencyKey,
  input_order_nos AS inputOrderNos,
  input_count AS inputCount,
  lookup_results AS lookupResults,
  applicant_id AS applicantId,
  applicant_account AS applicantAccount,
  status,
  failure_code AS failureCode,
  failure_message AS failureMessage,
  last_operator_account AS lastOperatorAccount,
  last_operated_at AS lastOperatedAt,
  queue_status AS queueStatus,
  attempt_count AS attemptCount,
  system_error_count AS systemErrorCount,
  last_error AS lastError,
  submitted_at AS submittedAt,
  lookup_completed_at AS lookupCompletedAt,
  confirmed_at AS confirmedAt`;

const RESULT_SELECT = `
  id,
  task_id AS taskId,
  invoice_request_id AS invoiceRequestId,
  invoice_no AS invoiceNo,
  invoice_amount AS invoiceAmount,
  refunded_order_count AS refundedOrderCount,
  refunded_amount AS refundedAmount,
  released_order_count AS releasedOrderCount,
  released_amount AS releasedAmount,
  status,
  reviewer_id AS reviewerId,
  reviewer_account AS reviewerAccount,
  reviewed_at AS reviewedAt,
  red_flushed_at AS redFlushedAt,
  created_at AS createdAt`;

export class RefundConflictError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = "RefundConflictError";
  }
}

function jsonArray<T = unknown>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (!value) return [];
  try {
    const parsed = JSON.parse(Buffer.isBuffer(value) ? value.toString("utf8") : String(value));
    return Array.isArray(parsed) ? parsed as T[] : [];
  } catch {
    return [];
  }
}

function jsonObject(value: unknown) {
  if (value && typeof value === "object" && !Buffer.isBuffer(value)) return value;
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.isBuffer(value) ? value.toString("utf8") : String(value));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function detailKey(sourceType: string, billDetailId: number) {
  return `${sourceType}:${billDetailId}`;
}

function toCents(value: string | number) {
  return Math.round(Number(value || 0) * 100);
}

function formatCents(value: number) {
  return (value / 100).toFixed(2);
}

function publicTask(row: RefundTaskRow) {
  return {
    id: Number(row.id),
    idempotencyKey: row.idempotencyKey,
    orderNos: jsonArray<string>(row.inputOrderNos).map(String),
    inputCount: Number(row.inputCount),
    lookupResults: jsonArray<RefundLookupResult>(row.lookupResults),
    applicantId: Number(row.applicantId),
    applicantAccount: row.applicantAccount,
    status: row.status,
    failureCode: row.failureCode,
    failureMessage: row.failureMessage,
    lastOperatorAccount: row.lastOperatorAccount,
    lastOperatedAt: row.lastOperatedAt,
    queueStatus: row.queueStatus,
    attemptCount: Number(row.attemptCount),
    systemErrorCount: Number(row.systemErrorCount),
    lastError: row.lastError,
    submittedAt: row.submittedAt,
    lookupCompletedAt: row.lookupCompletedAt,
    confirmedAt: row.confirmedAt,
  };
}

function publicResult(row: RefundResultRow) {
  return {
    id: Number(row.id),
    taskId: Number(row.taskId),
    invoiceRequestId: Number(row.invoiceRequestId),
    invoiceNo: row.invoiceNo,
    invoiceAmount: Number(row.invoiceAmount || 0),
    refundedOrderCount: Number(row.refundedOrderCount),
    refundedAmount: Number(row.refundedAmount || 0),
    releasedOrderCount: Number(row.releasedOrderCount),
    releasedAmount: Number(row.releasedAmount || 0),
    status: row.status,
    reviewerId: row.reviewerId ? Number(row.reviewerId) : null,
    reviewerAccount: row.reviewerAccount,
    reviewedAt: row.reviewedAt,
    redFlushedAt: row.redFlushedAt,
    createdAt: row.createdAt,
  };
}

function publicRefundOrder(row: RefundOrderRow) {
  return {
    id: Number(row.id),
    resultId: Number(row.resultId),
    originalAllocationId: Number(row.originalAllocationId),
    sourceType: row.sourceType,
    billDetailId: Number(row.billDetailId),
    partitionDate: String(row.partitionDate).slice(0, 10),
    matchedInputOrderNos: jsonArray<string>(row.matchedInputOrderNos).map(String),
    orderNo: row.orderNo,
    otherOrderNo1: row.otherOrderNo1,
    otherOrderNo2: row.otherOrderNo2,
    refundedAmount: Number(row.refundedAmount || 0),
    identifiers: jsonArray(row.identifierSnapshot),
    recognitionProjectNames: jsonArray(row.recognitionProjectSnapshot).map(String),
  };
}

function publicOperation(row: RefundOperationRow) {
  return {
    id: Number(row.id),
    taskId: Number(row.taskId),
    resultId: row.resultId ? Number(row.resultId) : null,
    action: row.action,
    actorId: row.actorId ? Number(row.actorId) : null,
    actorAccount: row.actorAccount,
    details: jsonObject(row.details),
    createdAt: row.createdAt,
  };
}

type Connection = Awaited<ReturnType<typeof createMysqlConnection>>;

async function selectTask(connection: Connection, taskId: number, forUpdate = false) {
  const [rows] = await connection.query<RefundTaskRow[]>(
    `SELECT ${TASK_SELECT}
     FROM invoice_refund_tasks
     WHERE id = ?
     LIMIT 1${forUpdate ? " FOR UPDATE" : ""}`,
    [taskId],
  );
  return rows[0] ?? null;
}

async function selectResult(connection: Connection, resultId: number, forUpdate = false) {
  const [rows] = await connection.query<RefundResultRow[]>(
    `SELECT ${RESULT_SELECT}
     FROM invoice_refund_results
     WHERE id = ?
     LIMIT 1${forUpdate ? " FOR UPDATE" : ""}`,
    [resultId],
  );
  return rows[0] ?? null;
}

async function loadResults(connection: Connection, taskIds: number[]) {
  if (taskIds.length === 0) return [];
  const placeholders = taskIds.map(() => "?").join(", ");
  const [rows] = await connection.query<RefundResultRow[]>(
    `SELECT ${RESULT_SELECT}
     FROM invoice_refund_results
     WHERE task_id IN (${placeholders})
     ORDER BY task_id, id`,
    taskIds,
  );
  return rows;
}

async function loadOperations(connection: Connection, taskId: number) {
  const [rows] = await connection.query<RefundOperationRow[]>(
    `SELECT
       id, task_id AS taskId, result_id AS resultId, action,
       actor_id AS actorId, actor_account AS actorAccount, details, created_at AS createdAt
     FROM invoice_refund_task_operations
     WHERE task_id = ?
     ORDER BY created_at, id`,
    [taskId],
  );
  return rows.map(publicOperation);
}

async function addOperation(
  connection: Connection,
  operationKey: string,
  taskId: number,
  resultId: number | null,
  action: "submitted" | "confirmed" | "approved",
  actorId: number | null,
  actorAccount: string,
  details: Record<string, unknown>,
) {
  await connection.execute(
    `INSERT INTO invoice_refund_task_operations
       (operation_key, task_id, result_id, action, actor_id, actor_account, details)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [operationKey, taskId, resultId, action, actorId, actorAccount, JSON.stringify(details)],
  );
}

async function listClaimTables(connection: Connection) {
  const [rows] = await connection.query<Array<RowDataPacket & { tableName: string }>>(
    `SELECT table_name AS tableName
     FROM information_schema.tables
     WHERE table_schema = DATABASE()
       AND (table_name = 'invoice_order_claims'
         OR table_name REGEXP '^invoice_order_claims_archive_[0-9]{6}$')
     ORDER BY CASE WHEN table_name = 'invoice_order_claims' THEN 0 ELSE 1 END, table_name DESC`,
  );
  return rows.map((row) => String(row.tableName)).filter(isRefundInvoiceClaimTable);
}

export async function createRefundTask(input: CreateRefundInput) {
  const orderNos = normalizeInvoiceOrderInputs(input.orderNos);
  if (orderNos.length === 0) throw new RefundConflictError("ORDER_NOS_REQUIRED", "请至少填写一个订单号");
  if (orderNos.length > 100) throw new RefundConflictError("TOO_MANY_ORDER_NOS", "单次最多填写100个订单号");
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const [existingRows] = await connection.query<RefundTaskRow[]>(
      `SELECT ${TASK_SELECT}
       FROM invoice_refund_tasks
       WHERE idempotency_key = ?
       LIMIT 1
       FOR UPDATE`,
      [input.idempotencyKey],
    );
    if (existingRows[0]) {
      await connection.commit();
      return publicTask(existingRows[0]);
    }
    const [insertResult] = await connection.execute<ResultSetHeader>(
      `INSERT INTO invoice_refund_tasks
         (idempotency_key, input_order_nos, input_count, applicant_id, applicant_account,
          status, last_operator_account, last_operated_at, queue_status, available_at)
       VALUES (?, ?, ?, ?, ?, 'queued', ?, NOW(), 'queued', NOW())`,
      [input.idempotencyKey, JSON.stringify(orderNos), orderNos.length, input.applicantId,
        input.applicantAccount, input.applicantAccount],
    );
    const taskId = Number(insertResult.insertId);
    await addOperation(connection, `submit:${taskId}`, taskId, null, "submitted",
      input.applicantId, input.applicantAccount, { inputCount: orderNos.length });
    const created = await selectTask(connection, taskId);
    await connection.commit();
    if (!created) throw new Error("退款任务创建后读取失败");
    return publicTask(created);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}

export async function listRefundTasks() {
  const connection = await createMysqlConnection();
  try {
    const [rows] = await connection.query<RefundTaskRow[]>(
      `SELECT ${TASK_SELECT} FROM invoice_refund_tasks ORDER BY id DESC LIMIT 500`,
    );
    const results = await loadResults(connection, rows.map((row) => Number(row.id)));
    const byTask = new Map<number, ReturnType<typeof publicResult>[]>();
    for (const result of results) {
      const values = byTask.get(Number(result.taskId)) ?? [];
      values.push(publicResult(result));
      byTask.set(Number(result.taskId), values);
    }
    return rows.map((row) => ({ ...publicTask(row), results: byTask.get(Number(row.id)) ?? [] }));
  } finally {
    await connection.end();
  }
}

export async function getRefundTaskDetail(taskId: number) {
  const connection = await createMysqlConnection();
  try {
    const task = await selectTask(connection, taskId);
    if (!task) return null;
    const [results, operations] = await Promise.all([
      loadResults(connection, [taskId]),
      loadOperations(connection, taskId),
    ]);
    return { ...publicTask(task), results: results.map(publicResult), operations };
  } finally {
    await connection.end();
  }
}

async function scanRefundCandidates(orderNos: string[]) {
  return runWithCrossAppDbHeavyLock("invoice-refund-lookup", async () => {
    const connection = await createMysqlConnection();
    try {
      const placeholders = orderNos.map(() => "?").join(", ");
      const candidates = new Map<string, RefundLookupCandidate>();
      let truncated = false;
      for (const tableName of await listClaimTables(connection)) {
        const remaining = REFUND_LOOKUP_CANDIDATE_LIMIT - candidates.size;
        if (remaining <= 0) {
          truncated = true;
          break;
        }
        const [rows] = await connection.query<Array<RowDataPacket & {
          sourceType: string; billDetailId: number; invoiceRequestId: number; allocationId: number;
          partitionDate: string; orderNo: string | null; otherOrderNo1: string | null;
          otherOrderNo2: string | null; invoiceNo: string; invoiceAmount: string;
          refundedAmount: string; existingRefundResultId: number | null;
        }>>(
          `SELECT
             claim.source_type AS sourceType, claim.bill_detail_id AS billDetailId,
             claim.request_id AS invoiceRequestId, claim.allocation_id AS allocationId,
             claim.partition_date AS partitionDate, claim.order_no AS orderNo,
             claim.other_order_no_1 AS otherOrderNo1, claim.other_order_no_2 AS otherOrderNo2,
             invoice.invoice_no AS invoiceNo, invoice.invoice_amount AS invoiceAmount,
             allocation.invoiced_amount AS refundedAmount,
             existing_result.id AS existingRefundResultId
           FROM ${tableName} claim
           INNER JOIN invoice_order_allocations allocation
             ON allocation.id = claim.allocation_id AND allocation.request_id = claim.request_id
            AND allocation.source_type = claim.source_type
            AND allocation.bill_detail_id = claim.bill_detail_id AND allocation.status = 'invoiced'
           INNER JOIN invoice_requests invoice
             ON invoice.id = claim.request_id AND invoice.invoice_method = 'order'
            AND invoice.status = 'invoice_success' AND invoice.invoice_no IS NOT NULL
           LEFT JOIN invoice_refund_results existing_result
             ON existing_result.invoice_request_id = claim.request_id
           WHERE claim.status = 'invoiced'
             AND (claim.order_no IN (${placeholders})
               OR claim.other_order_no_1 IN (${placeholders})
               OR claim.other_order_no_2 IN (${placeholders}))
           LIMIT ?`,
          [...orderNos, ...orderNos, ...orderNos, remaining],
        );
        if (rows.length >= remaining) truncated = true;
        for (const row of rows) {
          const key = detailKey(row.sourceType, Number(row.billDetailId));
          if (candidates.has(key)) continue;
          candidates.set(key, {
            key, sourceType: row.sourceType, billDetailId: Number(row.billDetailId),
            invoiceRequestId: Number(row.invoiceRequestId), allocationId: Number(row.allocationId),
            partitionDate: String(row.partitionDate).slice(0, 10), invoiceNo: row.invoiceNo,
            invoiceAmount: Number(row.invoiceAmount || 0), refundedAmount: Number(row.refundedAmount || 0),
            orderNo: row.orderNo, otherOrderNo1: row.otherOrderNo1, otherOrderNo2: row.otherOrderNo2,
            existingRefundResultId: row.existingRefundResultId ? Number(row.existingRefundResultId) : null,
          });
        }
      }
      const results = orderNos.map((inputOrderNo): RefundLookupResult => {
        const matches = Array.from(candidates.values()).filter((candidate) => (
          candidate.orderNo === inputOrderNo || candidate.otherOrderNo1 === inputOrderNo
          || candidate.otherOrderNo2 === inputOrderNo
        ));
        const available = matches.filter((candidate) => !candidate.existingRefundResultId);
        return {
          inputOrderNo,
          status: classifyRefundLookupCandidates(matches.length, available.length),
          candidates: matches,
        };
      });
      return { results, truncated };
    } finally {
      await connection.end();
    }
  });
}

export async function processRefundLookupTask(taskId: number) {
  const readConnection = await createMysqlConnection();
  let task: RefundTaskRow | null;
  try {
    task = await selectTask(readConnection, taskId);
  } finally {
    await readConnection.end();
  }
  if (!task) return;
  if (task.status !== "queued") {
    const completionConnection = await createMysqlConnection();
    try {
      await completionConnection.execute(
        `UPDATE invoice_refund_tasks
         SET queue_status = 'succeeded', lease_owner = NULL, lease_expires_at = NULL,
             queue_finished_at = NOW()
         WHERE id = ?`,
        [taskId],
      );
    } finally {
      await completionConnection.end();
    }
    return;
  }
  const lookup = await scanRefundCandidates(jsonArray<string>(task.inputOrderNos).map(String));
  const lookupResults = lookup.results;
  const hasAvailableCandidate = lookupResults.some((result) => (
    result.candidates.some((candidate) => !candidate.existingRefundResultId)
  )) && !lookup.truncated;
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const locked = await selectTask(connection, taskId, true);
    if (!locked || locked.status !== "queued") {
      await connection.execute(
        `UPDATE invoice_refund_tasks SET queue_status = 'succeeded', lease_owner = NULL,
         lease_expires_at = NULL, queue_finished_at = NOW() WHERE id = ?`, [taskId]);
      await connection.commit();
      return;
    }
    await connection.execute(
      `UPDATE invoice_refund_tasks
       SET lookup_results = ?, status = ?, failure_code = ?, failure_message = ?,
           lookup_completed_at = NOW(), last_operator_account = 'system', last_operated_at = NOW(),
           queue_status = 'succeeded', system_error_count = 0, lease_owner = NULL,
           lease_expires_at = NULL, last_error = NULL, queue_finished_at = NOW()
       WHERE id = ?`,
      [JSON.stringify(lookupResults), hasAvailableCandidate ? "pending_confirmation" : "match_failed",
        hasAvailableCandidate ? null : lookup.truncated ? "TOO_MANY_MATCHES" : "ORDER_NOT_FOUND",
        hasAvailableCandidate ? null : lookup.truncated
          ? "匹配到的已开票订单超过5000条，请减少本批订单号后重新提交"
          : "填写的订单号均未找到可退款的已开票订单", taskId],
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}

function selectedLookupCandidates(task: RefundTaskRow, selections: RefundConfirmationSelection[]) {
  const outcomes = jsonArray<RefundLookupResult>(task.lookupResults);
  const outcomesByInput = new Map(outcomes.map((outcome) => [outcome.inputOrderNo, outcome]));
  const selectedByInput = new Set<string>();
  const selectedByIdentity = new Map<string, { candidate: RefundLookupCandidate; inputOrderNos: string[] }>();
  for (const selection of selections) {
    const inputOrderNo = String(selection.inputOrderNo || "").trim();
    if (selectedByInput.has(inputOrderNo)) {
      throw new RefundConflictError("SELECTION_INVALID", `订单号 ${inputOrderNo} 不能重复确认`);
    }
    selectedByInput.add(inputOrderNo);
    const candidate = outcomesByInput.get(inputOrderNo)?.candidates.find((item) => (
      item.sourceType === selection.sourceType && Number(item.billDetailId) === Number(selection.billDetailId)
      && !item.existingRefundResultId
    ));
    if (!candidate) {
      throw new RefundConflictError("SELECTION_INVALID", `订单号 ${inputOrderNo} 的退款明细已失效`);
    }
    const key = detailKey(candidate.sourceType, Number(candidate.billDetailId));
    const existing = selectedByIdentity.get(key);
    if (existing) existing.inputOrderNos.push(inputOrderNo);
    else selectedByIdentity.set(key, { candidate, inputOrderNos: [inputOrderNo] });
  }
  return Array.from(selectedByIdentity.values());
}

export async function confirmRefundTask(
  taskId: number,
  selections: RefundConfirmationSelection[],
  actorId: number,
  actorAccount: string,
) {
  if (selections.length === 0) throw new RefundConflictError("SELECTION_REQUIRED", "请至少确认一条实际退款订单");
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const task = await selectTask(connection, taskId, true);
    if (!task) throw new RefundConflictError("TASK_NOT_FOUND", "退款任务不存在");
    if (Number(task.applicantId) !== actorId) throw new RefundConflictError("TASK_FORBIDDEN", "只能确认本人提交的退款任务");
    if (["pending_review", "partially_red_flushed", "red_flushed"].includes(task.status)) {
      await connection.commit();
      return getRefundTaskDetail(taskId);
    }
    if (task.status !== "pending_confirmation") {
      throw new RefundConflictError("TASK_STATE_CHANGED", "当前退款任务不能确认，请刷新后重试");
    }
    const selected = selectedLookupCandidates(task, selections);
    const byInvoice = new Map<number, typeof selected>();
    for (const item of selected) {
      const values = byInvoice.get(item.candidate.invoiceRequestId) ?? [];
      values.push(item);
      byInvoice.set(item.candidate.invoiceRequestId, values);
    }
    const createdResultIds: number[] = [];
    for (const [invoiceRequestId, refundItems] of Array.from(byInvoice.entries()).sort((left, right) => left[0] - right[0])) {
      const [invoiceRows] = await connection.query<InvoiceRow[]>(
        `SELECT id, invoice_no AS invoiceNo, invoice_amount AS invoiceAmount, status,
                invoice_method AS invoiceMethod FROM invoice_requests WHERE id = ? LIMIT 1 FOR UPDATE`,
        [invoiceRequestId],
      );
      const invoice = invoiceRows[0];
      if (!invoice || invoice.status !== "invoice_success" || invoice.invoiceMethod !== "order" || !invoice.invoiceNo) {
        throw new RefundConflictError("INVOICE_STATE_CHANGED", "原票据状态已经变化，不能确认退款");
      }
      const [allocations] = await connection.query<AllocationRow[]>(
        `SELECT id, request_id AS requestId, source_type AS sourceType,
                bill_detail_id AS billDetailId, partition_date AS partitionDate, status,
                invoiced_amount AS invoicedAmount, identifier_snapshot AS identifierSnapshot,
                recognition_project_snapshot AS recognitionProjectSnapshot
         FROM invoice_order_allocations WHERE request_id = ? AND status = 'invoiced'
         ORDER BY source_type, bill_detail_id FOR UPDATE`,
        [invoiceRequestId],
      );
      const allocationsByIdentity = new Map(allocations.map((allocation) => [
        detailKey(allocation.sourceType, Number(allocation.billDetailId)), allocation,
      ]));
      let refundedCents = 0;
      for (const item of refundItems) {
        const allocation = allocationsByIdentity.get(item.candidate.key);
        if (!allocation || Number(allocation.id) !== Number(item.candidate.allocationId)) {
          throw new RefundConflictError("ORDER_STATE_CHANGED", "原票据订单分配已经变化，不能确认退款");
        }
        refundedCents += toCents(allocation.invoicedAmount);
      }
      const totalCents = allocations.reduce((sum, allocation) => sum + toCents(allocation.invoicedAmount), 0);
      const [resultInsert] = await connection.execute<ResultSetHeader>(
        `INSERT INTO invoice_refund_results
           (task_id, invoice_request_id, invoice_no, invoice_amount, refunded_order_count,
            refunded_amount, released_order_count, released_amount, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending_review')`,
        [taskId, invoiceRequestId, invoice.invoiceNo, Number(invoice.invoiceAmount || 0).toFixed(2),
          refundItems.length, formatCents(refundedCents), allocations.length - refundItems.length,
          formatCents(totalCents - refundedCents)],
      );
      const resultId = Number(resultInsert.insertId);
      createdResultIds.push(resultId);
      for (const item of refundItems) {
        const allocation = allocationsByIdentity.get(item.candidate.key)!;
        await connection.execute(
          `INSERT INTO invoice_refund_orders
             (result_id, original_allocation_id, source_type, bill_detail_id, partition_date,
              matched_input_order_nos, order_no, other_order_no_1, other_order_no_2,
              refunded_amount, identifier_snapshot, recognition_project_snapshot)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [resultId, allocation.id, allocation.sourceType, allocation.billDetailId,
            String(allocation.partitionDate).slice(0, 10), JSON.stringify(Array.from(new Set(item.inputOrderNos))),
            item.candidate.orderNo, item.candidate.otherOrderNo1, item.candidate.otherOrderNo2,
            Number(allocation.invoicedAmount || 0).toFixed(2),
            JSON.stringify(jsonArray(allocation.identifierSnapshot)),
            JSON.stringify(jsonArray(allocation.recognitionProjectSnapshot))],
        );
      }
    }
    await connection.execute(
      `UPDATE invoice_refund_tasks SET status = 'pending_review', lookup_results = NULL, confirmed_at = NOW(),
       failure_code = NULL, failure_message = NULL, last_operator_account = ?, last_operated_at = NOW()
       WHERE id = ? AND status = 'pending_confirmation'`,
      [actorAccount, taskId],
    );
    await addOperation(connection, `confirm:${taskId}`, taskId, null, "confirmed", actorId, actorAccount,
      { selectedOrderCount: selected.length, resultCount: createdResultIds.length });
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    if ((error as { code?: string }).code === "ER_DUP_ENTRY") {
      throw new RefundConflictError("INVOICE_REFUND_EXISTS", "选中的票据或订单已存在退款任务");
    }
    throw error;
  } finally {
    await connection.end();
  }
  return getRefundTaskDetail(taskId);
}

async function loadRefundOrders(connection: Connection, resultId: number) {
  const [rows] = await connection.query<RefundOrderRow[]>(
    `SELECT id, result_id AS resultId, original_allocation_id AS originalAllocationId,
            source_type AS sourceType, bill_detail_id AS billDetailId, partition_date AS partitionDate,
            matched_input_order_nos AS matchedInputOrderNos, order_no AS orderNo,
            other_order_no_1 AS otherOrderNo1, other_order_no_2 AS otherOrderNo2,
            refunded_amount AS refundedAmount, identifier_snapshot AS identifierSnapshot,
            recognition_project_snapshot AS recognitionProjectSnapshot
     FROM invoice_refund_orders WHERE result_id = ? ORDER BY id`,
    [resultId],
  );
  return rows;
}

export async function getRefundResultDetail(resultId: number) {
  const connection = await createMysqlConnection();
  let result: RefundResultRow | null;
  let task: RefundTaskRow | null = null;
  let refundOrders: RefundOrderRow[] = [];
  let operations: ReturnType<typeof publicOperation>[] = [];
  try {
    result = await selectResult(connection, resultId);
    if (result) {
      [task, refundOrders, operations] = await Promise.all([
        selectTask(connection, Number(result.taskId)), loadRefundOrders(connection, resultId),
        loadOperations(connection, Number(result.taskId)),
      ]);
    }
  } finally {
    await connection.end();
  }
  if (!result || !task) return null;
  const method = await getInvoiceRequestMethod(Number(result.invoiceRequestId));
  const invoice = method === "order" ? await getInvoiceOrderRequestDetail(Number(result.invoiceRequestId)) : null;
  return { ...publicResult(result), task: publicTask(task), refundOrders: refundOrders.map(publicRefundOrder), operations, invoice };
}

async function loadClaimsForInvoice(connection: Connection, invoiceRequestId: number) {
  const claims: ClaimRow[] = [];
  for (const tableName of await listClaimTables(connection)) {
    const [rows] = await connection.query<ClaimSourceRow[]>(
      `SELECT source_type AS sourceType, bill_detail_id AS billDetailId,
              request_id AS requestId, allocation_id AS allocationId, status
       FROM ${tableName} WHERE request_id = ? AND status IN ('invoiced', 'refunded')
       ORDER BY source_type, bill_detail_id FOR UPDATE`,
      [invoiceRequestId],
    );
    claims.push(...rows.map((row) => ({ ...row, tableName })));
  }
  return claims;
}

export async function markRefundResultRedFlushed(
  resultId: number,
  reviewerId: number,
  reviewerAccount: string,
) {
  await runWithCrossAppDbHeavyLock("invoice-refund-red-flush", async () => {
    const connection = await createMysqlConnection();
    try {
      await connection.beginTransaction();
      const result = await selectResult(connection, resultId, true);
      if (!result) throw new RefundConflictError("RESULT_NOT_FOUND", "退款红冲结果不存在");
      if (result.status === "red_flushed") {
        await connection.commit();
        return;
      }
      const task = await selectTask(connection, Number(result.taskId), true);
      if (!task || !["pending_review", "partially_red_flushed"].includes(task.status)) {
        throw new RefundConflictError("RESULT_STATE_CHANGED", "当前退款红冲结果不能审核通过");
      }
      const [invoiceRows] = await connection.query<InvoiceRow[]>(
        `SELECT id, invoice_no AS invoiceNo, invoice_amount AS invoiceAmount, status,
                invoice_method AS invoiceMethod FROM invoice_requests WHERE id = ? LIMIT 1 FOR UPDATE`,
        [result.invoiceRequestId],
      );
      const invoice = invoiceRows[0];
      if (!invoice || invoice.status !== "invoice_success" || invoice.invoiceNo !== result.invoiceNo) {
        throw new RefundConflictError("INVOICE_STATE_CHANGED", "原票据状态或票据号码已经变化");
      }
      const [allocations] = await connection.query<AllocationRow[]>(
        `SELECT id, request_id AS requestId, source_type AS sourceType,
                bill_detail_id AS billDetailId, partition_date AS partitionDate, status,
                invoiced_amount AS invoicedAmount, identifier_snapshot AS identifierSnapshot,
                recognition_project_snapshot AS recognitionProjectSnapshot
         FROM invoice_order_allocations WHERE request_id = ? AND status = 'invoiced'
         ORDER BY source_type, bill_detail_id FOR UPDATE`,
        [result.invoiceRequestId],
      );
      const refundOrders = await loadRefundOrders(connection, resultId);
      const claims = await loadClaimsForInvoice(connection, Number(result.invoiceRequestId));
      const refundIdentityKeys = refundOrders.map((order) => detailKey(order.sourceType, Number(order.billDetailId)));
      const claimsByIdentity = new Map<string, ClaimRow>();
      for (const claim of claims) {
        const key = detailKey(claim.sourceType, Number(claim.billDetailId));
        if (claimsByIdentity.has(key)) throw new RefundConflictError("CLAIM_STATE_CHANGED", "同一订单存在重复开票占用记录");
        claimsByIdentity.set(key, claim);
      }
      if (allocations.length !== claimsByIdentity.size) {
        throw new RefundConflictError("CLAIM_STATE_CHANGED", "原票据订单占用记录不完整，不能红冲");
      }
      let actionPlan: ReturnType<typeof planRefundClaimActions>;
      try {
        actionPlan = planRefundClaimActions(
          allocations.map((allocation) => detailKey(allocation.sourceType, Number(allocation.billDetailId))),
          refundIdentityKeys,
        );
      } catch (error) {
        throw new RefundConflictError("ORDER_STATE_CHANGED", error instanceof Error ? error.message : "退款订单范围已经变化");
      }
      const allocationsByKey = new Map(allocations.map((allocation) => [
        detailKey(allocation.sourceType, Number(allocation.billDetailId)), allocation,
      ]));
      for (const planned of actionPlan) {
        const allocation = allocationsByKey.get(planned.key)!;
        const key = planned.key;
        const claim = claimsByIdentity.get(key);
        if (!claim || Number(claim.allocationId) !== Number(allocation.id) || claim.status !== "invoiced") {
          throw new RefundConflictError("CLAIM_STATE_CHANGED", "原票据订单占用状态已经变化，不能红冲");
        }
        if (planned.action === "refunded") {
          const [updateResult] = await connection.execute<ResultSetHeader>(
            `UPDATE ${claim.tableName} SET status = 'refunded'
             WHERE source_type = ? AND bill_detail_id = ? AND status = 'invoiced'`,
            [claim.sourceType, claim.billDetailId],
          );
          if (updateResult.affectedRows !== 1) throw new RefundConflictError("CLAIM_STATE_CHANGED", "退款订单占用更新失败");
        } else {
          const [deleteResult] = await connection.execute<ResultSetHeader>(
            `DELETE FROM ${claim.tableName}
             WHERE source_type = ? AND bill_detail_id = ? AND status = 'invoiced'`,
            [claim.sourceType, claim.billDetailId],
          );
          if (deleteResult.affectedRows !== 1) throw new RefundConflictError("CLAIM_STATE_CHANGED", "未退款订单占用释放失败");
        }
      }
      await connection.execute(
        `UPDATE invoice_refund_results SET status = 'red_flushed', reviewer_id = ?,
         reviewer_account = ?, reviewed_at = NOW(), red_flushed_at = NOW()
         WHERE id = ? AND status = 'pending_review'`,
        [reviewerId, reviewerAccount, resultId],
      );
      await addOperation(connection, `approve:${resultId}`, Number(result.taskId), resultId,
        "approved", reviewerId, reviewerAccount,
        { invoiceNo: result.invoiceNo, refundedOrderCount: refundOrders.length,
          releasedOrderCount: allocations.length - refundOrders.length });
      const [statusRows] = await connection.query<Array<RowDataPacket & { pendingCount: number }>>(
        `SELECT SUM(status = 'pending_review') AS pendingCount FROM invoice_refund_results WHERE task_id = ?`,
        [result.taskId],
      );
      const nextTaskStatus = Number(statusRows[0]?.pendingCount || 0) === 0 ? "red_flushed" : "partially_red_flushed";
      await connection.execute(
        `UPDATE invoice_refund_tasks SET status = ?, last_operator_account = ?,
         last_operated_at = NOW(), failure_code = NULL, failure_message = NULL WHERE id = ?`,
        [nextTaskStatus, reviewerAccount, result.taskId],
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      await connection.end();
    }
  });
  return getRefundResultDetail(resultId);
}
