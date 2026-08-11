import type { RowDataPacket } from "mysql2/promise";
import { createMysqlConnection } from "../queries/connection";
import { getInvoiceRequestDetail } from "./invoiceFlowService";
import { getInvoiceOrderRequestDetail, getInvoiceRequestMethod } from "./invoiceOrderService";
import { isRefundInvoiceClaimTable, resolveRefundLookupTarget } from "./refundLookupDecision";

export type RefundLookupMethod = "invoice_no" | "order_no";
export type RefundRequestStatus = "queued" | "pending_review" | "match_failed" | "red_flushed";

type RefundRequestRow = RowDataPacket & {
  id: number;
  idempotencyKey: string;
  lookupMethod: RefundLookupMethod;
  lookupValue: string;
  invoiceRequestId: number | null;
  invoiceNo: string | null;
  applicantId: number;
  applicantAccount: string;
  reviewerId: number | null;
  reviewerAccount: string | null;
  status: RefundRequestStatus;
  failureCode: string | null;
  failureMessage: string | null;
  lastOperatorAccount: string;
  lastOperatedAt: string;
  submittedAt: string;
  matchedAt: string | null;
  reviewedAt: string | null;
  redFlushedAt: string | null;
};

type CreateRefundInput = {
  idempotencyKey: string;
  lookupMethod: RefundLookupMethod;
  lookupValue: string;
  applicantId: number;
  applicantAccount: string;
};

export class RefundConflictError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = "RefundConflictError";
  }
}

const REFUND_SELECT = `
  id,
  idempotency_key AS idempotencyKey,
  lookup_method AS lookupMethod,
  lookup_value AS lookupValue,
  invoice_request_id AS invoiceRequestId,
  invoice_no AS invoiceNo,
  applicant_id AS applicantId,
  applicant_account AS applicantAccount,
  reviewer_id AS reviewerId,
  reviewer_account AS reviewerAccount,
  status,
  failure_code AS failureCode,
  failure_message AS failureMessage,
  last_operator_account AS lastOperatorAccount,
  last_operated_at AS lastOperatedAt,
  submitted_at AS submittedAt,
  matched_at AS matchedAt,
  reviewed_at AS reviewedAt,
  red_flushed_at AS redFlushedAt`;

function publicRefundRequest(row: RefundRequestRow) {
  return {
    id: Number(row.id),
    idempotencyKey: row.idempotencyKey,
    lookupMethod: row.lookupMethod,
    lookupValue: row.lookupValue,
    invoiceRequestId: row.invoiceRequestId ? Number(row.invoiceRequestId) : null,
    invoiceNo: row.invoiceNo,
    applicantId: Number(row.applicantId),
    applicantAccount: row.applicantAccount,
    reviewerId: row.reviewerId ? Number(row.reviewerId) : null,
    reviewerAccount: row.reviewerAccount,
    status: row.status,
    failureCode: row.failureCode,
    failureMessage: row.failureMessage,
    lastOperatorAccount: row.lastOperatorAccount,
    lastOperatedAt: row.lastOperatedAt,
    submittedAt: row.submittedAt,
    matchedAt: row.matchedAt,
    reviewedAt: row.reviewedAt,
    redFlushedAt: row.redFlushedAt,
  };
}

async function selectRefundRequest(
  connection: Awaited<ReturnType<typeof createMysqlConnection>>,
  requestId: number,
  forUpdate = false,
) {
  const [rows] = await connection.query<RefundRequestRow[]>(
    `SELECT ${REFUND_SELECT}
     FROM invoice_refund_requests
     WHERE id = ?
     LIMIT 1${forUpdate ? " FOR UPDATE" : ""}`,
    [requestId],
  );
  return rows[0] ?? null;
}

async function addRefundEvent(
  connection: Awaited<ReturnType<typeof createMysqlConnection>>,
  requestId: number,
  fromStatus: string | null,
  toStatus: string,
  actorId: number | null,
  actorAccount: string,
  reason: string,
) {
  await connection.execute(
    `INSERT INTO invoice_refund_status_events
       (request_id, from_status, to_status, actor_id, actor_account, reason)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [requestId, fromStatus, toStatus, actorId, actorAccount, reason.slice(0, 500)],
  );
}

export async function createRefundRequest(input: CreateRefundInput) {
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const [existingRows] = await connection.query<RefundRequestRow[]>(
      `SELECT ${REFUND_SELECT}
       FROM invoice_refund_requests
       WHERE idempotency_key = ?
       LIMIT 1
       FOR UPDATE`,
      [input.idempotencyKey],
    );
    if (existingRows[0]) {
      await connection.commit();
      return publicRefundRequest(existingRows[0]);
    }

    const [insertResult] = await connection.execute<{
      insertId: number;
    } & import("mysql2").ResultSetHeader>(
      `INSERT INTO invoice_refund_requests
         (idempotency_key, lookup_method, lookup_value, applicant_id, applicant_account,
          status, last_operator_account, last_operated_at)
       VALUES (?, ?, ?, ?, ?, 'queued', ?, NOW())`,
      [
        input.idempotencyKey,
        input.lookupMethod,
        input.lookupValue,
        input.applicantId,
        input.applicantAccount,
        input.applicantAccount,
      ],
    );
    const requestId = Number(insertResult.insertId);
    await connection.execute(
      `INSERT INTO invoice_refund_lookup_tasks (request_id, status, available_at)
       VALUES (?, 'queued', NOW())`,
      [requestId],
    );
    await addRefundEvent(
      connection,
      requestId,
      null,
      "queued",
      input.applicantId,
      input.applicantAccount,
      "提交退款红冲申请，进入查找队列",
    );
    const created = await selectRefundRequest(connection, requestId);
    await connection.commit();
    if (!created) throw new Error("退款红冲申请创建后读取失败");
    return publicRefundRequest(created);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}

export async function listRefundRequests() {
  const connection = await createMysqlConnection();
  try {
    const [rows] = await connection.query<RefundRequestRow[]>(
      `SELECT ${REFUND_SELECT}
       FROM invoice_refund_requests
       ORDER BY id DESC
       LIMIT 500`,
    );
    return rows.map(publicRefundRequest);
  } finally {
    await connection.end();
  }
}

export async function getRefundRequestDetail(requestId: number) {
  const connection = await createMysqlConnection();
  let request: RefundRequestRow | null;
  try {
    request = await selectRefundRequest(connection, requestId);
  } finally {
    await connection.end();
  }
  if (!request) return null;
  const publicRequest = publicRefundRequest(request);
  if (!publicRequest.invoiceRequestId) return { ...publicRequest, invoice: null };
  const method = await getInvoiceRequestMethod(publicRequest.invoiceRequestId);
  const invoice = method === "order"
    ? await getInvoiceOrderRequestDetail(publicRequest.invoiceRequestId)
    : await getInvoiceRequestDetail(publicRequest.invoiceRequestId);
  return { ...publicRequest, invoice };
}

async function lookupByInvoiceNo(invoiceNo: string) {
  const connection = await createMysqlConnection();
  try {
    const [rows] = await connection.query<Array<RowDataPacket & { requestId: number }>>(
      `SELECT id AS requestId
       FROM invoice_requests
       WHERE invoice_no = ? AND status = 'invoice_success'
       ORDER BY id
       LIMIT 2`,
      [invoiceNo],
    );
    return Array.from(new Set(rows.map((row) => Number(row.requestId))));
  } finally {
    await connection.end();
  }
}

async function lookupByOrderNo(orderNo: string) {
  const connection = await createMysqlConnection();
  try {
    const [tableRows] = await connection.query<Array<RowDataPacket & { tableName: string }>>(
      `SELECT table_name AS tableName
       FROM information_schema.tables
       WHERE table_schema = DATABASE()
         AND (table_name = 'invoice_order_claims'
           OR table_name REGEXP '^invoice_order_claims_archive_[0-9]{6}$')
       ORDER BY CASE WHEN table_name = 'invoice_order_claims' THEN 0 ELSE 1 END, table_name DESC`,
    );
    const requestIds = new Set<number>();
    for (const row of tableRows) {
      const tableName = String(row.tableName);
      if (!isRefundInvoiceClaimTable(tableName)) continue;
      const [matches] = await connection.query<Array<RowDataPacket & { requestId: number }>>(
        `SELECT DISTINCT request_id AS requestId
         FROM ${tableName}
         WHERE status = 'invoiced'
           AND (order_no = ? OR other_order_no_1 = ? OR other_order_no_2 = ?)
         LIMIT 2`,
        [orderNo, orderNo, orderNo],
      );
      for (const match of matches) requestIds.add(Number(match.requestId));
      if (requestIds.size > 1) break;
    }
    return Array.from(requestIds);
  } finally {
    await connection.end();
  }
}

async function completeLookupFailure(
  taskId: number,
  requestId: number,
  code: string,
  message: string,
) {
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const request = await selectRefundRequest(connection, requestId, true);
    if (!request || request.status !== "queued") {
      await connection.execute(
        `UPDATE invoice_refund_lookup_tasks
         SET status = 'succeeded', lease_owner = NULL, lease_expires_at = NULL, finished_at = NOW()
         WHERE id = ?`,
        [taskId],
      );
      await connection.commit();
      return;
    }
    await connection.execute(
      `UPDATE invoice_refund_requests
       SET status = 'match_failed', failure_code = ?, failure_message = ?,
           last_operator_account = 'system', last_operated_at = NOW()
       WHERE id = ?`,
      [code, message.slice(0, 500), requestId],
    );
    await connection.execute(
      `UPDATE invoice_refund_lookup_tasks
       SET status = 'succeeded', system_error_count = 0, lease_owner = NULL,
           lease_expires_at = NULL, last_error = ?, finished_at = NOW()
       WHERE id = ?`,
      [message.slice(0, 1000), taskId],
    );
    await addRefundEvent(connection, requestId, request.status, "match_failed", null, "system", message);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}

export async function processRefundLookupTask(taskId: number, requestId: number) {
  const connection = await createMysqlConnection();
  let request: RefundRequestRow | null;
  try {
    request = await selectRefundRequest(connection, requestId);
  } finally {
    await connection.end();
  }
  if (!request || request.status !== "queued") {
    const completionConnection = await createMysqlConnection();
    try {
      await completionConnection.execute(
        `UPDATE invoice_refund_lookup_tasks
         SET status = 'succeeded', lease_owner = NULL, lease_expires_at = NULL, finished_at = NOW()
         WHERE id = ?`,
        [taskId],
      );
    } finally {
      await completionConnection.end();
    }
    return;
  }

  const requestIds = request.lookupMethod === "invoice_no"
    ? await lookupByInvoiceNo(request.lookupValue)
    : await lookupByOrderNo(request.lookupValue);
  const target = resolveRefundLookupTarget(requestIds);
  if (target.status === "not_found") {
    await completeLookupFailure(taskId, requestId, "INVOICE_NOT_FOUND", "未找到已经开票的对应票据");
    return;
  }
  if (target.status === "ambiguous") {
    await completeLookupFailure(taskId, requestId, "INVOICE_AMBIGUOUS", "该号码对应多张票据，不能自动确定红冲目标");
    return;
  }

  const invoiceRequestId = target.requestId;
  const completionConnection = await createMysqlConnection();
  try {
    await completionConnection.beginTransaction();
    const lockedRequest = await selectRefundRequest(completionConnection, requestId, true);
    if (!lockedRequest || lockedRequest.status !== "queued") {
      await completionConnection.execute(
        `UPDATE invoice_refund_lookup_tasks
         SET status = 'succeeded', lease_owner = NULL, lease_expires_at = NULL, finished_at = NOW()
         WHERE id = ?`,
        [taskId],
      );
      await completionConnection.commit();
      return;
    }
    const [invoiceRows] = await completionConnection.query<Array<RowDataPacket & {
      invoiceNo: string | null;
      status: string;
    }>>(
      `SELECT invoice_no AS invoiceNo, status
       FROM invoice_requests
       WHERE id = ?
       LIMIT 1
       FOR UPDATE`,
      [invoiceRequestId],
    );
    const invoice = invoiceRows[0];
    if (!invoice || invoice.status !== "invoice_success") {
      await completionConnection.rollback();
      await completeLookupFailure(taskId, requestId, "INVOICE_NOT_ISSUED", "对应开票请求尚未开票成功");
      return;
    }
    if (!invoice.invoiceNo) {
      await completionConnection.rollback();
      await completeLookupFailure(taskId, requestId, "INVOICE_NO_MISSING", "对应历史票据没有模拟票据号码");
      return;
    }
    const [duplicateRows] = await completionConnection.query<Array<RowDataPacket & { id: number; status: string }>>(
      `SELECT id, status
       FROM invoice_refund_requests
       WHERE invoice_request_id = ? AND id <> ?
       LIMIT 1
       FOR UPDATE`,
      [invoiceRequestId, requestId],
    );
    if (duplicateRows[0]) {
      await completionConnection.rollback();
      await completeLookupFailure(taskId, requestId, "INVOICE_REFUND_EXISTS", "该票据已经存在退款红冲申请");
      return;
    }
    await completionConnection.execute(
      `UPDATE invoice_refund_requests
       SET invoice_request_id = ?, invoice_no = ?, status = 'pending_review',
           failure_code = NULL, failure_message = NULL, matched_at = NOW(),
           last_operator_account = 'system', last_operated_at = NOW()
       WHERE id = ? AND status = 'queued'`,
      [invoiceRequestId, invoice.invoiceNo, requestId],
    );
    await completionConnection.execute(
      `UPDATE invoice_refund_lookup_tasks
       SET status = 'succeeded', system_error_count = 0, lease_owner = NULL,
           lease_expires_at = NULL, last_error = NULL, finished_at = NOW()
       WHERE id = ?`,
      [taskId],
    );
    await addRefundEvent(
      completionConnection,
      requestId,
      lockedRequest.status,
      "pending_review",
      null,
      "system",
      `匹配票据 ${invoice.invoiceNo}，等待审核`,
    );
    await completionConnection.commit();
  } catch (error) {
    await completionConnection.rollback();
    throw error;
  } finally {
    await completionConnection.end();
  }
}

export async function markRefundRedFlushed(
  requestId: number,
  reviewerId: number,
  reviewerAccount: string,
) {
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const request = await selectRefundRequest(connection, requestId, true);
    if (!request) throw new RefundConflictError("REQUEST_NOT_FOUND", "退款红冲申请不存在");
    if (request.status === "red_flushed") {
      await connection.commit();
      return getRefundRequestDetail(requestId);
    }
    if (request.status !== "pending_review" || !request.invoiceRequestId || !request.invoiceNo) {
      throw new RefundConflictError("REQUEST_STATE_CHANGED", "当前退款红冲申请不能审核通过");
    }
    const [invoiceRows] = await connection.query<Array<RowDataPacket & { status: string; invoiceNo: string | null }>>(
      `SELECT status, invoice_no AS invoiceNo
       FROM invoice_requests
       WHERE id = ?
       LIMIT 1
       FOR UPDATE`,
      [request.invoiceRequestId],
    );
    const invoice = invoiceRows[0];
    if (!invoice || invoice.status !== "invoice_success" || invoice.invoiceNo !== request.invoiceNo) {
      throw new RefundConflictError("INVOICE_STATE_CHANGED", "原票据状态或票据号码已经变化");
    }
    await connection.execute(
      `UPDATE invoice_refund_requests
       SET status = 'red_flushed', reviewer_id = ?, reviewer_account = ?,
           reviewed_at = NOW(), red_flushed_at = NOW(),
           last_operator_account = ?, last_operated_at = NOW(),
           failure_code = NULL, failure_message = NULL
       WHERE id = ? AND status = 'pending_review'`,
      [reviewerId, reviewerAccount, reviewerAccount, requestId],
    );
    await addRefundEvent(
      connection,
      requestId,
      request.status,
      "red_flushed",
      reviewerId,
      reviewerAccount,
      `审核通过，整张票据 ${request.invoiceNo} 已模拟红冲`,
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
  return getRefundRequestDetail(requestId);
}
