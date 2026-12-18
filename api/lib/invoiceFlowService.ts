import { LIST_PAGE_SIZE } from "../../src/lib/listPagination";
import { allocateInvoiceRequestNo, InvoiceRequestSequenceExhaustedError } from "./invoiceRequestNo";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { createMysqlConnection } from "../queries/connection";
import {
  calculateInvoiceAllocationSummary,
  formatCents,
  resolveInvoiceRequestCents,
  toCents,
  type InvoiceAmountMode,
  type InvoiceAllocationRow,
} from "./invoiceAmounts";
import { getMonthDateRange, toLiteralLikePattern } from "./invoiceFlowLookup";
import { resolveInvoiceFlowRecognitionSource } from "./invoiceFlowRecognition";
import { shouldRequireFlowConfirmation, shouldWaitForRecognition } from "./invoiceMatchDecision";
import { formatSimulatedInvoiceNo } from "./invoiceNumber";
import {
  InvoicePlatformAllocationValidationError,
  normalizeInvoicePlatformAllocations,
  resolveFundraisingPlatformOptions,
  saveInvoicePlatformAllocations,
  type InvoicePlatformAllocationInput,
} from "./invoicePlatformAllocations";
import { loadTicketInformationSettingsSnapshot } from "./ticketSettings";

export type InvoiceRequestStatus =
  | "queued"
  | "matching"
  | "waiting_recognition"
  | "pending_confirmation"
  | "pending_review"
  | "invoicing"
  | "invoice_success"
  | "cannot_invoice"
  | "match_failed"
  | "cancelled";

type LookupMode = "exact" | "fuzzy";
type LookupMethod = "account_name_date" | "bank_reference" | "account_name_month_keyword";
type StoredLookupMethod = LookupMethod | "order_numbers";
type StoredInvoiceAmountMode = InvoiceAmountMode | "unspecified";

const FLOW_RECOGNITION_EVIDENCE_SELECT = `
  CASE
    WHEN flow.income_rule_id IS NOT NULL
      OR EXISTS (
        SELECT 1
        FROM match_results arrival_result
        WHERE arrival_result.bank_flow_id = flow.id
          AND arrival_result.income_rule_id IS NOT NULL
      )
    THEN 1 ELSE 0
  END AS hasArrivalRecognition,
  CASE
    WHEN EXISTS (
      SELECT 1
      FROM match_results detail_result
      WHERE detail_result.bank_flow_id = flow.id
        AND detail_result.rule_item_id IS NOT NULL
    )
      OR EXISTS (
        SELECT 1
        FROM multi_day_match_group_flows group_flow
        WHERE group_flow.bank_flow_id = flow.id
      )
      OR EXISTS (
        SELECT 1
        FROM recognition_tasks recognition_task
        INNER JOIN recognition_rules recognition_rule
          ON recognition_rule.id = recognition_task.rule_id
        INNER JOIN counterparty_records counterparty
          ON counterparty.alias = recognition_rule.matched_counterparty_alias
        WHERE recognition_task.id = flow.task_id
          AND counterparty.recognition_type = '明细认账'
      )
    THEN 1 ELSE 0
  END AS hasDetailRecognition
`;

type InvoiceRequestRow = RowDataPacket & {
  id: number;
  requestNo: string;
  idempotencyKey: string;
  invoiceMethod?: "bank_flow" | "order" | "meituan" | "bytedance" | "gongyi_baobei";
  lookupMode: LookupMode;
  lookupMethod: StoredLookupMethod;
  arrivalDate: string | null;
  arrivalMonth: string | null;
  accountName: string | null;
  bankName: string | null;
  referenceNo: string | null;
  amountMode: StoredInvoiceAmountMode;
  requestedAmount: string;
  invoiceAmount: string;
  invoiceNo: string | null;
  title: string | null;
  taxNo: string | null;
  applicantId: number;
  applicantName: string;
  applicantPhone: string | null;
  applicantEmail: string | null;
  mailingAddress: string | null;
  remarks: string | null;
  autoFillProjectInfoSnapshot: number;
  autoFillDonationDateSnapshot: number;
  ticketCodeSnapshot: string | null;
  reviewerModeSnapshot: "review_account" | "custom" | null;
  customReviewerSnapshot: string | null;
  payeeSnapshot: string | null;
  reviewerId: number | null;
  reviewerAccount: string | null;
  selectedBankFlowId: number | null;
  status: InvoiceRequestStatus;
  failureCode: string | null;
  failureMessage: string | null;
  submittedAt: string;
  matchedAt: string | null;
  invoicedAt: string | null;
};

type CandidateQueryRow = RowDataPacket & {
  bankFlowId: number;
  bankName: string;
  referenceNo: string;
  transactionTime: string;
  counterpartyName: string | null;
  recognitionStatus: "unrecognized" | "partial_matched" | "recognized" | "large_variance";
  flowAmount: string;
  pendingAmount: string;
  invoicedAmount: string;
  hasArrivalRecognition: number;
  hasDetailRecognition: number;
};

type CandidateEvaluationRow = Pick<
  CandidateQueryRow,
  | "recognitionStatus"
  | "flowAmount"
  | "pendingAmount"
  | "invoicedAmount"
  | "hasArrivalRecognition"
  | "hasDetailRecognition"
>;

type StoredCandidateRow = RowDataPacket & {
  id: number;
  requestId: number;
  bankFlowId: number;
  rankOrder: number;
  bankName: string;
  referenceNo: string;
  transactionTime: string;
  counterpartyName: string | null;
  flowAmount: string;
  pendingAmount: string;
  invoicedAmount: string;
  availableAmount: string;
  isEligible: number;
  exclusionCode: string | null;
  exclusionMessage: string | null;
  isSelected: number;
};

type RecognitionProjectRow = RowDataPacket & {
  incomeProject: string | null;
};

type RecognitionPlatformProjectRow = RowDataPacket & {
  platformProjectName: string | null;
  platformProjectDisplayName: string | null;
};

type AllocationDbRow = RowDataPacket & {
  id: number;
  requestId: number;
  bankFlowId: number;
  status: InvoiceAllocationRow["status"];
  reservedAmount: string;
  invoicedAmount: string;
};

type FlowDbRow = RowDataPacket & {
  id: number;
  bankName: string;
  referenceNo: string;
  transactionTime: string;
  counterpartyName: string | null;
  income: string;
  recognitionStatus: CandidateQueryRow["recognitionStatus"];
  hasArrivalRecognition: number;
  hasDetailRecognition: number;
};

type MatchTaskDbRow = RowDataPacket & {
  id: number;
  status: "queued" | "running" | "retry_wait" | "succeeded" | "failed";
};

export type CreateInvoiceRequestInput = {
  idempotencyKey: string;
  lookupMode: LookupMode;
  lookupMethod: LookupMethod;
  arrivalDate?: string;
  arrivalMonth?: string;
  accountName?: string;
  bankName?: string;
  referenceNo?: string;
  amountMode?: InvoiceAmountMode;
  requestedAmount?: number;
  title?: string;
  taxNo?: string;
  applicantId: number;
  applicantName: string;
  applicantPhone?: string;
  applicantEmail?: string;
  mailingAddress?: string;
  remarks?: string;
};

export type InvoiceSupplementInput = {
  amountMode: InvoiceAmountMode;
  requestedAmount?: number;
  title: string;
  taxNo: string;
  applicantPhone: string;
  applicantEmail?: string;
  mailingAddress?: string;
  remarks?: string;
};

export class InvoiceFlowConflictError extends Error {
  constructor(
    public readonly code:
      | "REQUEST_STATE_CHANGED"
      | "FLOW_NOT_RECOGNIZED"
      | "FLOW_DETAIL_RECOGNITION"
      | "FLOW_AMOUNT_INSUFFICIENT"
      | "CANDIDATE_NOT_AVAILABLE"
      | "PLATFORM_ALLOCATION_INVALID",
    message: string,
  ) {
    super(message);
  }
}

async function loadFlowFundraisingPlatformOptions(
  connection: Awaited<ReturnType<typeof createMysqlConnection>>,
  bankFlowId: number,
) {
  const [rows] = await connection.query<RecognitionPlatformProjectRow[]>(
    `SELECT
       platform_project_name AS platformProjectName,
       platform_project_display_name AS platformProjectDisplayName
     FROM match_results
     WHERE bank_flow_id = ?
       AND COALESCE(
         NULLIF(TRIM(platform_project_display_name), ''),
         NULLIF(TRIM(platform_project_name), '')
       ) IS NOT NULL
     ORDER BY id`,
    [bankFlowId],
  );
  return resolveFundraisingPlatformOptions(
    connection,
    rows.map((row) => row.platformProjectDisplayName || row.platformProjectName),
  );
}

function cleanOptional(value: string | null | undefined) {
  const cleaned = String(value ?? "").trim();
  return cleaned || null;
}

function addDays(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + days));
  return [
    value.getUTCFullYear(),
    String(value.getUTCMonth() + 1).padStart(2, "0"),
    String(value.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function publicRequest(row: InvoiceRequestRow & Partial<{
  selectedBankName: string | null;
  selectedReferenceNo: string | null;
  selectedTransactionTime: string | null;
  selectedCounterpartyName: string | null;
  flowAmount: string | null;
  pendingAmount: string | null;
  invoicedFlowAmount: string | null;
  availableAmount: string | null;
  refundResultId: number | null;
  redFlushedAt: string | null;
}>) {
  return {
    id: Number(row.id),
    requestNo: row.requestNo,
    invoiceMethod: "bank_flow" as const,
    lookupMode: row.lookupMode,
    lookupMethod: (row.lookupMethod === "order_numbers" ? "account_name_date" : row.lookupMethod) as LookupMethod,
    arrivalDate: row.arrivalDate,
    arrivalMonth: row.arrivalMonth,
    accountName: row.accountName,
    bankName: row.selectedBankName || row.bankName,
    referenceNo: row.selectedReferenceNo || row.referenceNo,
    amountMode: row.amountMode,
    requestedAmount: Number(row.requestedAmount || 0),
    invoiceAmount: Number(row.invoiceAmount || 0),
    invoiceNo: row.invoiceNo,
    title: row.title,
    taxNo: row.taxNo,
    applicantId: Number(row.applicantId),
    applicantName: row.applicantName,
    applicantPhone: row.applicantPhone,
    applicantEmail: row.applicantEmail,
    mailingAddress: row.mailingAddress,
    remarks: row.remarks,
    autoFillProjectInfoSnapshot: Boolean(row.autoFillProjectInfoSnapshot),
    autoFillDonationDateSnapshot: Boolean(row.autoFillDonationDateSnapshot),
    ticketCodeSnapshot: row.ticketCodeSnapshot,
    reviewerModeSnapshot: row.reviewerModeSnapshot,
    customReviewerSnapshot: row.customReviewerSnapshot,
    payeeSnapshot: row.payeeSnapshot,
    reviewerId: row.reviewerId ? Number(row.reviewerId) : null,
    reviewerAccount: row.reviewerAccount,
    selectedBankFlowId: row.selectedBankFlowId ? Number(row.selectedBankFlowId) : null,
    selectedTransactionTime: row.selectedTransactionTime || null,
    selectedCounterpartyName: row.selectedCounterpartyName || null,
    flowAmount: Number(row.flowAmount || 0),
    pendingAmount: Number(row.pendingAmount || 0),
    invoicedFlowAmount: Number(row.invoicedFlowAmount || 0),
    availableAmount: Number(row.availableAmount || 0),
    status: row.status,
    failureCode: row.failureCode,
    failureMessage: row.failureMessage,
    submittedAt: row.submittedAt,
    matchedAt: row.matchedAt,
    invoicedAt: row.invoicedAt,
    refundResultId: row.refundResultId ? Number(row.refundResultId) : null,
    redFlushedAt: row.redFlushedAt || null,
  };
}

async function selectRequestById(connection: Awaited<ReturnType<typeof createMysqlConnection>>, id: number) {
  const [rows] = await connection.query<InvoiceRequestRow[]>(
    `SELECT
       id,
       request_no AS requestNo,
       idempotency_key AS idempotencyKey,
       lookup_mode AS lookupMode,
       lookup_method AS lookupMethod,
       arrival_date AS arrivalDate,
       arrival_month AS arrivalMonth,
       account_name AS accountName,
       bank_name AS bankName,
       reference_no AS referenceNo,
       amount_mode AS amountMode,
       requested_amount AS requestedAmount,
       invoice_amount AS invoiceAmount,
       invoice_no AS invoiceNo,
       title,
       tax_no AS taxNo,
       applicant_id AS applicantId,
       applicant_name AS applicantName,
       applicant_phone AS applicantPhone,
       applicant_email AS applicantEmail,
       mailing_address AS mailingAddress,
       remarks,
       auto_fill_project_info_snapshot AS autoFillProjectInfoSnapshot,
       auto_fill_donation_date_snapshot AS autoFillDonationDateSnapshot,
       ticket_code_snapshot AS ticketCodeSnapshot,
       reviewer_mode_snapshot AS reviewerModeSnapshot,
       custom_reviewer_snapshot AS customReviewerSnapshot,
       payee_snapshot AS payeeSnapshot,
       reviewer_id AS reviewerId,
       reviewer_account AS reviewerAccount,
       selected_bank_flow_id AS selectedBankFlowId,
       status,
       failure_code AS failureCode,
       failure_message AS failureMessage,
       submitted_at AS submittedAt,
       matched_at AS matchedAt,
       invoiced_at AS invoicedAt
     FROM invoice_requests
     WHERE id = ?
     LIMIT 1`,
    [id],
  );
  return rows[0] ?? null;
}

async function selectRequestByIdForUpdate(
  connection: Awaited<ReturnType<typeof createMysqlConnection>>,
  id: number,
) {
  const [rows] = await connection.query<InvoiceRequestRow[]>(
    `SELECT
       id,
       request_no AS requestNo,
       idempotency_key AS idempotencyKey,
       lookup_mode AS lookupMode,
       lookup_method AS lookupMethod,
       arrival_date AS arrivalDate,
       arrival_month AS arrivalMonth,
       account_name AS accountName,
       bank_name AS bankName,
       reference_no AS referenceNo,
       amount_mode AS amountMode,
       requested_amount AS requestedAmount,
       invoice_amount AS invoiceAmount,
       invoice_no AS invoiceNo,
       title,
       tax_no AS taxNo,
       applicant_id AS applicantId,
       applicant_name AS applicantName,
       applicant_phone AS applicantPhone,
       applicant_email AS applicantEmail,
       mailing_address AS mailingAddress,
       remarks,
       auto_fill_project_info_snapshot AS autoFillProjectInfoSnapshot,
       auto_fill_donation_date_snapshot AS autoFillDonationDateSnapshot,
       ticket_code_snapshot AS ticketCodeSnapshot,
       reviewer_mode_snapshot AS reviewerModeSnapshot,
       custom_reviewer_snapshot AS customReviewerSnapshot,
       payee_snapshot AS payeeSnapshot,
       reviewer_id AS reviewerId,
       reviewer_account AS reviewerAccount,
       selected_bank_flow_id AS selectedBankFlowId,
       status,
       failure_code AS failureCode,
       failure_message AS failureMessage,
       submitted_at AS submittedAt,
       matched_at AS matchedAt,
       invoiced_at AS invoicedAt
     FROM invoice_requests
     WHERE id = ?
     LIMIT 1
     FOR UPDATE`,
    [id],
  );
  return rows[0] ?? null;
}

async function selectRequestByIdempotencyKey(
  connection: Awaited<ReturnType<typeof createMysqlConnection>>,
  idempotencyKey: string,
) {
  const [rows] = await connection.query<Array<RowDataPacket & { id: number }>>(
    `SELECT id
     FROM invoice_requests
     WHERE idempotency_key = ?
     LIMIT 1`,
    [idempotencyKey],
  );
  return rows[0] ? selectRequestById(connection, Number(rows[0].id)) : null;
}

async function addStatusEvent(
  connection: Awaited<ReturnType<typeof createMysqlConnection>>,
  requestId: number,
  fromStatus: string | null,
  toStatus: string,
  actorId: number | null,
  reason: string | null,
) {
  await connection.execute(
    `INSERT INTO invoice_status_events
       (request_id, from_status, to_status, actor_id, reason)
     VALUES (?, ?, ?, ?, ?)`,
    [requestId, fromStatus, toStatus, actorId, reason],
  );
}

export async function createInvoiceRequest(input: CreateInvoiceRequestInput) {
  const connection = await createMysqlConnection();
  const isFuzzyLookup = input.lookupMode === "fuzzy";
  const amountMode: StoredInvoiceAmountMode = isFuzzyLookup
    ? "unspecified"
    : input.amountMode || "specified";
  const requestedAmount = amountMode === "full_available" || amountMode === "unspecified"
    ? "0.00"
    : formatCents(toCents(input.requestedAmount));
  try {
    await connection.beginTransaction();
    const [existingRows] = await connection.query<InvoiceRequestRow[]>(
      `SELECT
         id,
         request_no AS requestNo,
         idempotency_key AS idempotencyKey,
         lookup_mode AS lookupMode,
         lookup_method AS lookupMethod,
         arrival_date AS arrivalDate,
         arrival_month AS arrivalMonth,
         account_name AS accountName,
         bank_name AS bankName,
         reference_no AS referenceNo,
         amount_mode AS amountMode,
         requested_amount AS requestedAmount,
         invoice_amount AS invoiceAmount,
         invoice_no AS invoiceNo,
         title,
         tax_no AS taxNo,
         applicant_id AS applicantId,
         applicant_name AS applicantName,
         applicant_phone AS applicantPhone,
         applicant_email AS applicantEmail,
         mailing_address AS mailingAddress,
         remarks,
         auto_fill_project_info_snapshot AS autoFillProjectInfoSnapshot,
         auto_fill_donation_date_snapshot AS autoFillDonationDateSnapshot,
         ticket_code_snapshot AS ticketCodeSnapshot,
         reviewer_mode_snapshot AS reviewerModeSnapshot,
         custom_reviewer_snapshot AS customReviewerSnapshot,
         payee_snapshot AS payeeSnapshot,
         reviewer_id AS reviewerId,
         reviewer_account AS reviewerAccount,
         selected_bank_flow_id AS selectedBankFlowId,
         status,
         failure_code AS failureCode,
         failure_message AS failureMessage,
         submitted_at AS submittedAt,
         matched_at AS matchedAt,
         invoiced_at AS invoicedAt
       FROM invoice_requests
       WHERE idempotency_key = ?
       LIMIT 1
       FOR UPDATE`,
      [input.idempotencyKey],
    );
    if (existingRows[0]) {
      await connection.commit();
      return publicRequest(existingRows[0]);
    }

    const settingsSnapshot = await loadTicketInformationSettingsSnapshot(connection);

    const requestNo = await allocateInvoiceRequestNo(connection);
    const [insertResult] = await connection.execute<ResultSetHeader>(
      `INSERT INTO invoice_requests (
         request_no,
         idempotency_key,
         source,
         invoice_method,
         lookup_mode,
         lookup_method,
         arrival_date,
         arrival_month,
         account_name,
         bank_name,
         reference_no,
         amount_mode,
         requested_amount,
         title,
         tax_no,
         applicant_id,
         applicant_name,
         applicant_phone,
         applicant_email,
         mailing_address,
         remarks,
         auto_fill_project_info_snapshot,
         auto_fill_donation_date_snapshot,
         ticket_code_snapshot,
         reviewer_mode_snapshot,
         custom_reviewer_snapshot,
         payee_snapshot,
         status
       ) VALUES (?, ?, 'manual', 'bank_flow', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued')`,
      [
        requestNo,
        input.idempotencyKey,
        input.lookupMode,
        input.lookupMethod,
        cleanOptional(input.arrivalDate),
        cleanOptional(input.arrivalMonth),
        cleanOptional(input.accountName),
        cleanOptional(input.bankName),
        cleanOptional(input.referenceNo),
        amountMode,
        requestedAmount,
        isFuzzyLookup ? null : cleanOptional(input.title),
        isFuzzyLookup ? null : (cleanOptional(input.taxNo)?.toUpperCase() ?? null),
        input.applicantId,
        input.applicantName.trim(),
        isFuzzyLookup ? null : cleanOptional(input.applicantPhone),
        isFuzzyLookup ? null : cleanOptional(input.applicantEmail),
        isFuzzyLookup ? null : cleanOptional(input.mailingAddress),
        isFuzzyLookup ? null : cleanOptional(input.remarks),
        settingsSnapshot.autoFillProjectInfo,
        settingsSnapshot.autoFillDonationDate,
        settingsSnapshot.ticketCode,
        settingsSnapshot.reviewerMode,
        settingsSnapshot.customReviewer,
        settingsSnapshot.payee,
      ],
    );
    const requestId = Number(insertResult.insertId);
    await connection.execute(
      `INSERT INTO invoice_match_tasks (request_id, status, available_at)
       VALUES (?, 'queued', NOW())`,
      [requestId],
    );
    await addStatusEvent(
      connection,
      requestId,
      null,
      "queued",
      input.applicantId,
      isFuzzyLookup ? "提交模糊流水查找申请" : "提交流水开票申请",
    );
    const created = await selectRequestById(connection, requestId);
    if (!created) throw new Error("开票申请创建后读取失败");
    await connection.commit();
    return publicRequest(created);
  } catch (error) {
    await connection.rollback();
    if ((error as { code?: string }).code === "ER_DUP_ENTRY" || error instanceof InvoiceRequestSequenceExhaustedError) {
      const existing = await selectRequestByIdempotencyKey(connection, input.idempotencyKey);
      if (existing) return publicRequest(existing);
    }
    throw error;
  } finally {
    await connection.end();
  }
}

export async function listInvoiceRequests(page: number) {
  const connection = await createMysqlConnection();
  try {
    const [[count]] = await connection.query<RowDataPacket[]>("SELECT COUNT(*) AS total FROM invoice_requests");
    const [rows] = await connection.query<Array<InvoiceRequestRow & RowDataPacket & {
      source: "manual" | "platform";
      selectedBankName: string | null;
      selectedReferenceNo: string | null;
      selectedTransactionTime: string | null;
      selectedCounterpartyName: string | null;
      refundResultId: number | null;
      redFlushedAt: string | null;
    }>>(
      `SELECT
         ir.id,
         ir.source,
         ir.request_no AS requestNo,
         ir.idempotency_key AS idempotencyKey,
         ir.invoice_method AS invoiceMethod,
         ir.lookup_mode AS lookupMode,
         ir.lookup_method AS lookupMethod,
         ir.arrival_date AS arrivalDate,
         ir.arrival_month AS arrivalMonth,
         ir.account_name AS accountName,
         ir.bank_name AS bankName,
         ir.reference_no AS referenceNo,
         ir.amount_mode AS amountMode,
         ir.requested_amount AS requestedAmount,
         ir.invoice_amount AS invoiceAmount,
         ir.invoice_no AS invoiceNo,
         ir.title,
         ir.tax_no AS taxNo,
         ir.applicant_id AS applicantId,
         ir.applicant_name AS applicantName,
         ir.applicant_phone AS applicantPhone,
         ir.applicant_email AS applicantEmail,
         ir.mailing_address AS mailingAddress,
         ir.remarks,
         ir.auto_fill_project_info_snapshot AS autoFillProjectInfoSnapshot,
         ir.auto_fill_donation_date_snapshot AS autoFillDonationDateSnapshot,
         ir.ticket_code_snapshot AS ticketCodeSnapshot,
         ir.reviewer_mode_snapshot AS reviewerModeSnapshot,
         ir.custom_reviewer_snapshot AS customReviewerSnapshot,
         ir.payee_snapshot AS payeeSnapshot,
         ir.reviewer_id AS reviewerId,
         ir.reviewer_account AS reviewerAccount,
         ir.selected_bank_flow_id AS selectedBankFlowId,
         ir.status,
         ir.failure_code AS failureCode,
         ir.failure_message AS failureMessage,
         ir.submitted_at AS submittedAt,
         ir.matched_at AS matchedAt,
         ir.invoiced_at AS invoicedAt,
         selected_candidate.bank_name AS selectedBankName,
         selected_candidate.reference_no AS selectedReferenceNo,
         selected_candidate.transaction_time AS selectedTransactionTime,
         selected_candidate.counterparty_name AS selectedCounterpartyName,
         mu.donation_count AS meituanOrderCount,
         gu.main_count AS gongyiMainCount,
         refund.id AS refundResultId,
         refund.red_flushed_at AS redFlushedAt
       FROM invoice_requests ir
       LEFT JOIN invoice_flow_candidates selected_candidate
         ON selected_candidate.request_id = ir.id
        AND selected_candidate.is_selected = 1
       LEFT JOIN meituan_invoice_uploads mu ON mu.invoice_request_id = ir.id
       LEFT JOIN gongyi_baobei_invoice_uploads gu ON gu.request_id = ir.id
       LEFT JOIN invoice_refund_results refund
         ON refund.invoice_request_id = ir.id
        AND refund.status = 'red_flushed'
       ORDER BY ir.id DESC
       LIMIT ? OFFSET ?`,
      [LIST_PAGE_SIZE, (page - 1) * LIST_PAGE_SIZE],
    );
    const publicRows = rows.map((row) => ({
      ...publicRequest(row),
      source: row.source,
      invoiceMethod: row.invoiceMethod ?? "bank_flow",
      ...(row.invoiceMethod === "meituan" ? { meituanOrderCount: Number(row.meituanOrderCount) } : {}),
      ...(row.invoiceMethod === "gongyi_baobei" && row.gongyiMainCount != null
        ? { gongyiMainCount: Number(row.gongyiMainCount) } : {}),
    }));
    const orderRequestIds = publicRows
      .filter((row) => row.invoiceMethod === "order")
      .map((row) => row.id);
    const orderNosByRequest = new Map<number, string[]>();
    if (orderRequestIds.length > 0) {
      const placeholders = orderRequestIds.map(() => "?").join(", ");
      const [inputRows] = await connection.query<Array<RowDataPacket & {
        requestId: number;
        inputOrderNo: string;
      }>>(
        `SELECT request_id AS requestId, input_order_no AS inputOrderNo
         FROM invoice_order_request_inputs
         WHERE request_id IN (${placeholders})
         ORDER BY request_id, rank_order, id`,
        orderRequestIds,
      );
      for (const input of inputRows) {
        const values = orderNosByRequest.get(Number(input.requestId)) ?? [];
        values.push(input.inputOrderNo);
        orderNosByRequest.set(Number(input.requestId), values);
      }
    }
    const items = publicRows.map((row) => ({
      ...row,
      orderNos: orderNosByRequest.get(row.id) ?? [],
    }));
    return { items, total: Number(count.total) };
  } finally {
    await connection.end();
  }
}

export async function getInvoiceRequestDetail(requestId: number) {
  const connection = await createMysqlConnection();
  try {
    const [rows] = await connection.query<Array<InvoiceRequestRow & RowDataPacket & {
      selectedBankName: string | null;
      selectedReferenceNo: string | null;
      selectedTransactionTime: string | null;
      selectedCounterpartyName: string | null;
      flowAmount: string | null;
      pendingAmount: string | null;
      invoicedFlowAmount: string | null;
      availableAmount: string | null;
    }>>(
      `SELECT
         ir.id,
         ir.request_no AS requestNo,
         ir.idempotency_key AS idempotencyKey,
         ir.invoice_method AS invoiceMethod,
         ir.lookup_mode AS lookupMode,
         ir.lookup_method AS lookupMethod,
         ir.arrival_date AS arrivalDate,
         ir.arrival_month AS arrivalMonth,
         ir.account_name AS accountName,
         ir.bank_name AS bankName,
         ir.reference_no AS referenceNo,
         ir.amount_mode AS amountMode,
         ir.requested_amount AS requestedAmount,
         ir.invoice_amount AS invoiceAmount,
         ir.invoice_no AS invoiceNo,
         ir.title,
         ir.tax_no AS taxNo,
         ir.applicant_id AS applicantId,
         ir.applicant_name AS applicantName,
         ir.applicant_phone AS applicantPhone,
         ir.applicant_email AS applicantEmail,
         ir.mailing_address AS mailingAddress,
         ir.remarks,
         ir.auto_fill_project_info_snapshot AS autoFillProjectInfoSnapshot,
         ir.auto_fill_donation_date_snapshot AS autoFillDonationDateSnapshot,
         ir.ticket_code_snapshot AS ticketCodeSnapshot,
         ir.reviewer_mode_snapshot AS reviewerModeSnapshot,
         ir.custom_reviewer_snapshot AS customReviewerSnapshot,
         ir.payee_snapshot AS payeeSnapshot,
         ir.reviewer_id AS reviewerId,
         ir.reviewer_account AS reviewerAccount,
         ir.selected_bank_flow_id AS selectedBankFlowId,
         ir.status,
         ir.failure_code AS failureCode,
         ir.failure_message AS failureMessage,
         ir.submitted_at AS submittedAt,
         ir.matched_at AS matchedAt,
         ir.invoiced_at AS invoicedAt,
         selected_candidate.bank_name AS selectedBankName,
         selected_candidate.reference_no AS selectedReferenceNo,
         selected_candidate.transaction_time AS selectedTransactionTime,
         selected_candidate.counterparty_name AS selectedCounterpartyName,
         selected_candidate.flow_amount AS flowAmount,
         selected_candidate.pending_amount AS pendingAmount,
         selected_candidate.invoiced_amount AS invoicedFlowAmount,
         selected_candidate.available_amount AS availableAmount
       FROM invoice_requests ir
       LEFT JOIN invoice_flow_candidates selected_candidate
         ON selected_candidate.request_id = ir.id
        AND selected_candidate.is_selected = 1
       WHERE ir.id = ?
       LIMIT 1`,
      [requestId],
    );
    const row = rows[0];
    if (!row) return null;

    const [candidateRows] = await connection.query<StoredCandidateRow[]>(
      `SELECT
         id,
         request_id AS requestId,
         bank_flow_id AS bankFlowId,
         rank_order AS rankOrder,
         bank_name AS bankName,
         reference_no AS referenceNo,
         transaction_time AS transactionTime,
         counterparty_name AS counterpartyName,
         flow_amount AS flowAmount,
         pending_amount AS pendingAmount,
         invoiced_amount AS invoicedAmount,
         available_amount AS availableAmount,
         is_eligible AS isEligible,
         exclusion_code AS exclusionCode,
         exclusion_message AS exclusionMessage,
         is_selected AS isSelected
       FROM invoice_flow_candidates
       WHERE request_id = ?
       ORDER BY rank_order, id`,
      [requestId],
    );

    let recognitionProjectNames: string[] = [];
    let fundraisingPlatformOptions: Awaited<ReturnType<typeof loadFlowFundraisingPlatformOptions>> = [];
    if (row.selectedBankFlowId) {
      const [recognitionProjectRows] = await connection.query<RecognitionProjectRow[]>(
        `SELECT income_project AS incomeProject
         FROM match_results
         WHERE bank_flow_id = ?
           AND rule_item_id IS NULL
           AND income_project IS NOT NULL
           AND TRIM(income_project) <> ''
         ORDER BY id`,
        [row.selectedBankFlowId],
      );
      recognitionProjectNames = Array.from(new Set(
        recognitionProjectRows
          .map((project) => project.incomeProject?.trim())
          .filter((project): project is string => Boolean(project)),
      ));
      fundraisingPlatformOptions = await loadFlowFundraisingPlatformOptions(
        connection,
        Number(row.selectedBankFlowId),
      );
    }

    return {
      ...publicRequest(row),
      recognitionProjectNames,
      fundraisingPlatformOptions,
      candidates: candidateRows.map((candidate) => ({
        id: Number(candidate.id),
        bankFlowId: Number(candidate.bankFlowId),
        bankName: candidate.bankName,
        referenceNo: candidate.referenceNo,
        transactionTime: candidate.transactionTime,
        counterpartyName: candidate.counterpartyName,
        flowAmount: Number(candidate.flowAmount || 0),
        pendingAmount: Number(candidate.pendingAmount || 0),
        invoicedAmount: Number(candidate.invoicedAmount || 0),
        availableAmount: Number(candidate.availableAmount || 0),
        isEligible: Boolean(candidate.isEligible),
        exclusionCode: candidate.exclusionCode,
        exclusionMessage: candidate.exclusionMessage,
        isSelected: Boolean(candidate.isSelected),
      })),
    };
  } finally {
    await connection.end();
  }
}

function evaluateCandidate(
  row: CandidateEvaluationRow,
  requestedCents: number,
  amountMode: StoredInvoiceAmountMode,
) {
  const flowCents = Math.max(0, toCents(row.flowAmount));
  const pendingCents = Math.max(0, toCents(row.pendingAmount));
  const invoicedCents = Math.max(0, toCents(row.invoicedAmount));
  const availableCents = Math.max(0, flowCents - pendingCents - invoicedCents);

  if (resolveInvoiceFlowRecognitionSource(row) === "detail") {
    return {
      isEligible: false,
      availableCents,
      exclusionCode: "FLOW_DETAIL_RECOGNITION",
      exclusionMessage: "该银行到账属于明细认账，不支持流水开票",
    };
  }

  if (row.recognitionStatus !== "recognized") {
    return {
      isEligible: false,
      availableCents,
      exclusionCode: "FLOW_NOT_RECOGNIZED",
      exclusionMessage: "流水尚未完成认账",
    };
  }
  if (amountMode === "unspecified") {
    if (availableCents > 0) {
      return {
        isEligible: true,
        availableCents,
        exclusionCode: null,
        exclusionMessage: null,
      };
    }
    const exclusionCode = invoicedCents >= flowCents
      ? "FLOW_FULLY_INVOICED"
      : "FLOW_FULLY_RESERVED";
    return {
      isEligible: false,
      availableCents,
      exclusionCode,
      exclusionMessage: exclusionCode === "FLOW_FULLY_INVOICED"
        ? "流水可开票金额已全部开票"
        : "流水可开票金额已全部进入待审或开票中",
    };
  }
  const effectiveRequestCents = resolveInvoiceRequestCents(
    amountMode,
    requestedCents,
    availableCents,
  );
  if (effectiveRequestCents <= 0 || effectiveRequestCents > availableCents) {
    const exclusionCode = invoicedCents >= flowCents
      ? "FLOW_FULLY_INVOICED"
      : pendingCents + invoicedCents >= flowCents
        ? "FLOW_FULLY_RESERVED"
        : "AVAILABLE_AMOUNT_INSUFFICIENT";
    const exclusionMessage = exclusionCode === "FLOW_FULLY_INVOICED"
      ? "流水可开票金额已全部开票"
      : exclusionCode === "FLOW_FULLY_RESERVED"
        ? "流水可开票金额已全部进入待审或开票中"
        : `剩余可开票金额为 ¥${formatCents(availableCents)}，不足本次申请金额`;
    return { isEligible: false, availableCents, exclusionCode, exclusionMessage };
  }
  return {
    isEligible: true,
    availableCents,
    exclusionCode: null,
    exclusionMessage: null,
  };
}

async function loadMatchingFlows(
  connection: Awaited<ReturnType<typeof createMysqlConnection>>,
  request: InvoiceRequestRow,
) {
  const usageSql = `
    COALESCE(SUM(
      CASE
        WHEN allocation.status IN ('reserved', 'invoicing') THEN allocation.reserved_amount
        ELSE 0
      END
    ), 0.00) AS pendingAmount,
    COALESCE(SUM(
      CASE
        WHEN allocation.status = 'invoiced' THEN allocation.invoiced_amount
        ELSE 0
      END
    ), 0.00) AS invoicedAmount
  `;
  const baseSelect = `
    SELECT
      flow.id AS bankFlowId,
      flow.bank_name AS bankName,
      flow.reference_no AS referenceNo,
      flow.transaction_time AS transactionTime,
      flow.counterparty_name AS counterpartyName,
      flow.recognition_status AS recognitionStatus,
      flow.income AS flowAmount,
      ${FLOW_RECOGNITION_EVIDENCE_SELECT},
      ${usageSql}
    FROM bank_flows flow
    LEFT JOIN invoice_flow_allocations allocation
      ON allocation.bank_flow_id = flow.id
     AND allocation.status <> 'released'
  `;

  if (request.lookupMethod === "account_name_date") {
    if (!request.arrivalDate || !request.accountName) return [];
    const [rows] = await connection.query<CandidateQueryRow[]>(
      `${baseSelect}
       WHERE flow.transaction_time >= ?
         AND flow.transaction_time < ?
         AND flow.counterparty_name = ?
         AND CAST(flow.income AS DECIMAL(18,2)) > 0
       GROUP BY
         flow.id,
         flow.task_id,
         flow.bank_name,
         flow.reference_no,
         flow.transaction_time,
         flow.counterparty_name,
         flow.recognition_status,
         flow.income_rule_id,
         flow.income
       ORDER BY flow.transaction_time, flow.id
       LIMIT 500`,
      [
        `${request.arrivalDate} 00:00:00`,
        `${addDays(request.arrivalDate, 1)} 00:00:00`,
        request.accountName,
      ],
    );
    return rows;
  }

  if (request.lookupMethod === "account_name_month_keyword") {
    if (!request.arrivalMonth || !request.accountName) return [];
    const range = getMonthDateRange(request.arrivalMonth);
    const [rows] = await connection.query<CandidateQueryRow[]>(
      `${baseSelect}
       WHERE flow.transaction_time >= ?
         AND flow.transaction_time < ?
         AND flow.counterparty_name LIKE ? ESCAPE '='
         AND CAST(flow.income AS DECIMAL(18,2)) > 0
       GROUP BY
         flow.id,
         flow.task_id,
         flow.bank_name,
         flow.reference_no,
         flow.transaction_time,
         flow.counterparty_name,
         flow.recognition_status,
         flow.income_rule_id,
         flow.income
       ORDER BY flow.transaction_time, flow.id
       LIMIT 500`,
      [
        `${range.start} 00:00:00`,
        `${range.end} 00:00:00`,
        toLiteralLikePattern(request.accountName),
      ],
    );
    return rows;
  }

  if (!request.bankName || !request.referenceNo) return [];
  const [rows] = await connection.query<CandidateQueryRow[]>(
    `${baseSelect}
     WHERE flow.reference_no = ?
       AND flow.bank_name = ?
       AND CAST(flow.income AS DECIMAL(18,2)) > 0
     GROUP BY
       flow.id,
       flow.task_id,
       flow.bank_name,
       flow.reference_no,
       flow.transaction_time,
       flow.counterparty_name,
       flow.recognition_status,
       flow.income_rule_id,
       flow.income
     ORDER BY flow.transaction_time, flow.id
     LIMIT 500`,
    [request.referenceNo, request.bankName],
  );
  return rows;
}

async function replaceCandidates(
  connection: Awaited<ReturnType<typeof createMysqlConnection>>,
  requestId: number,
  rows: CandidateQueryRow[],
  requestedCents: number,
  amountMode: StoredInvoiceAmountMode,
  selectedBankFlowId: number | null,
) {
  await connection.beginTransaction();
  try {
    await connection.execute("DELETE FROM invoice_flow_candidates WHERE request_id = ?", [requestId]);
    if (rows.length > 0) {
      const values = rows.flatMap((row, index) => {
        const rankOrder = index + 1;
        const evaluated = evaluateCandidate(row, requestedCents, amountMode);
        return [
          requestId,
          row.bankFlowId,
          rankOrder,
          row.bankName,
          row.referenceNo,
          row.transactionTime,
          row.counterpartyName,
          formatCents(toCents(row.flowAmount)),
          formatCents(toCents(row.pendingAmount)),
          formatCents(toCents(row.invoicedAmount)),
          formatCents(evaluated.availableCents),
          evaluated.isEligible ? 1 : 0,
          evaluated.exclusionCode,
          evaluated.exclusionMessage,
          Number(row.bankFlowId) === selectedBankFlowId ? 1 : 0,
        ];
      });
      const placeholders = rows.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
      await connection.execute(
        `INSERT INTO invoice_flow_candidates (
           request_id,
           bank_flow_id,
           rank_order,
           bank_name,
           reference_no,
           transaction_time,
           counterparty_name,
           flow_amount,
           pending_amount,
           invoiced_amount,
           available_amount,
           is_eligible,
           exclusion_code,
           exclusion_message,
           is_selected
         ) VALUES ${placeholders}`,
        values,
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  }
}

export async function reserveFlowForRequest(
  requestId: number,
  bankFlowId: number,
  actorId: number | null,
  supplement?: InvoiceSupplementInput,
) {
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const [requestRows] = await connection.query<InvoiceRequestRow[]>(
      `SELECT
         id,
         request_no AS requestNo,
         idempotency_key AS idempotencyKey,
         lookup_mode AS lookupMode,
         lookup_method AS lookupMethod,
         arrival_date AS arrivalDate,
         arrival_month AS arrivalMonth,
         account_name AS accountName,
         bank_name AS bankName,
         reference_no AS referenceNo,
         amount_mode AS amountMode,
         requested_amount AS requestedAmount,
         invoice_amount AS invoiceAmount,
         invoice_no AS invoiceNo,
         title,
         tax_no AS taxNo,
         applicant_id AS applicantId,
         applicant_name AS applicantName,
         applicant_phone AS applicantPhone,
         applicant_email AS applicantEmail,
         mailing_address AS mailingAddress,
         remarks,
         auto_fill_project_info_snapshot AS autoFillProjectInfoSnapshot,
         auto_fill_donation_date_snapshot AS autoFillDonationDateSnapshot,
         ticket_code_snapshot AS ticketCodeSnapshot,
         reviewer_mode_snapshot AS reviewerModeSnapshot,
         custom_reviewer_snapshot AS customReviewerSnapshot,
         payee_snapshot AS payeeSnapshot,
         reviewer_id AS reviewerId,
         reviewer_account AS reviewerAccount,
         selected_bank_flow_id AS selectedBankFlowId,
         status,
         failure_code AS failureCode,
         failure_message AS failureMessage,
         submitted_at AS submittedAt,
         matched_at AS matchedAt,
         invoiced_at AS invoicedAt
       FROM invoice_requests
       WHERE id = ?
       FOR UPDATE`,
      [requestId],
    );
    const request = requestRows[0];
    if (!request) throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "开票申请不存在");
    if (request.status === "pending_review" && Number(request.selectedBankFlowId) === bankFlowId) {
      await connection.commit();
      return;
    }
    const allowedStatuses = actorId === null
      ? ["queued", "matching", "waiting_recognition", "pending_confirmation"]
      : ["pending_confirmation"];
    if (!allowedStatuses.includes(request.status)) {
      throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "申请状态已变化，请刷新后重试");
    }

    let amountMode: InvoiceAmountMode;
    let submittedRequestedAmount: string;
    let title = request.title;
    let taxNo = request.taxNo;
    let applicantPhone = request.applicantPhone;
    let applicantEmail = request.applicantEmail;
    let mailingAddress = request.mailingAddress;
    let remarks = request.remarks;

    if (request.lookupMode === "fuzzy") {
      if (supplement) {
        amountMode = supplement.amountMode;
        submittedRequestedAmount = amountMode === "full_available"
          ? "0.00"
          : formatCents(toCents(supplement.requestedAmount));
        title = supplement.title.trim();
        taxNo = supplement.taxNo.trim().toUpperCase();
        applicantPhone = supplement.applicantPhone.trim();
        applicantEmail = cleanOptional(supplement.applicantEmail);
        mailingAddress = cleanOptional(supplement.mailingAddress);
        remarks = cleanOptional(supplement.remarks);
      } else {
        if (request.amountMode === "unspecified" || !title || !taxNo || !applicantPhone) {
          throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "请先补全票据申请信息");
        }
        amountMode = request.amountMode;
        submittedRequestedAmount = request.requestedAmount;
      }
    } else {
      if (request.amountMode === "unspecified" || !title || !taxNo || !applicantPhone) {
        throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "开票申请信息不完整，请重新提交");
      }
      amountMode = request.amountMode;
      submittedRequestedAmount = request.requestedAmount;
    }

    const [candidateRows] = await connection.query<StoredCandidateRow[]>(
      `SELECT
         id,
         request_id AS requestId,
         bank_flow_id AS bankFlowId,
         rank_order AS rankOrder,
         bank_name AS bankName,
         reference_no AS referenceNo,
         transaction_time AS transactionTime,
         counterparty_name AS counterpartyName,
         flow_amount AS flowAmount,
         pending_amount AS pendingAmount,
         invoiced_amount AS invoicedAmount,
         available_amount AS availableAmount,
         is_eligible AS isEligible,
         exclusion_code AS exclusionCode,
         exclusion_message AS exclusionMessage,
         is_selected AS isSelected
       FROM invoice_flow_candidates
       WHERE request_id = ?
         AND bank_flow_id = ?
       FOR UPDATE`,
      [requestId, bankFlowId],
    );
    const candidate = candidateRows[0];
    if (!candidate || (request.lookupMode === "exact" && !candidate.isEligible)) {
      throw new InvoiceFlowConflictError("CANDIDATE_NOT_AVAILABLE", "候选流水已不可用，请重新匹配");
    }

    const [flowRows] = await connection.query<FlowDbRow[]>(
      `SELECT
         flow.id,
         flow.bank_name AS bankName,
         flow.reference_no AS referenceNo,
         flow.transaction_time AS transactionTime,
         flow.counterparty_name AS counterpartyName,
         flow.income,
         flow.recognition_status AS recognitionStatus,
         ${FLOW_RECOGNITION_EVIDENCE_SELECT}
       FROM bank_flows flow
       WHERE flow.id = ?
       FOR UPDATE`,
      [bankFlowId],
    );
    const flow = flowRows[0];
    if (!flow) {
      throw new InvoiceFlowConflictError("CANDIDATE_NOT_AVAILABLE", "候选流水已不可用，请重新匹配");
    }
    if (resolveInvoiceFlowRecognitionSource(flow) === "detail") {
      throw new InvoiceFlowConflictError(
        "FLOW_DETAIL_RECOGNITION",
        "该银行到账属于明细认账，不支持流水开票",
      );
    }
    if (request.lookupMode === "fuzzy" && flow.recognitionStatus !== "recognized") {
      const waitingMessage = "已选择的银行流水尚未完成认账";
      await connection.execute(
        `UPDATE invoice_flow_candidates
         SET is_selected = CASE WHEN bank_flow_id = ? THEN 1 ELSE 0 END
         WHERE request_id = ?`,
        [bankFlowId, requestId],
      );
      await connection.execute(
        `UPDATE invoice_requests
         SET requested_amount = ?,
             amount_mode = ?,
             title = ?,
             tax_no = ?,
             applicant_phone = ?,
             applicant_email = ?,
             mailing_address = ?,
             remarks = ?,
             selected_bank_flow_id = ?,
             status = 'waiting_recognition',
             failure_code = 'WAITING_RECOGNITION',
             failure_message = ?,
             matched_at = NOW()
         WHERE id = ?`,
        [
          submittedRequestedAmount,
          amountMode,
          title,
          taxNo,
          applicantPhone,
          applicantEmail,
          mailingAddress,
          remarks,
          bankFlowId,
          waitingMessage,
          requestId,
        ],
      );
      await connection.execute(
        `UPDATE invoice_match_tasks
         SET status = 'succeeded',
             attempt_count = 0,
             system_error_count = 0,
             available_at = NOW(),
             lease_owner = NULL,
             lease_expires_at = NULL,
             last_error = ?,
             finished_at = NOW()
         WHERE request_id = ?`,
        [waitingMessage, requestId],
      );
      await addStatusEvent(
        connection,
        requestId,
        request.status,
        "waiting_recognition",
        actorId,
        `选择流水 ${flow.referenceNo}，等待认账`,
      );
      await connection.commit();
      return;
    }
    if (flow.recognitionStatus !== "recognized") {
      throw new InvoiceFlowConflictError("FLOW_NOT_RECOGNIZED", "流水当前不是已认账状态");
    }

    const [allocationRows] = await connection.query<AllocationDbRow[]>(
      `SELECT
         id,
         request_id AS requestId,
         bank_flow_id AS bankFlowId,
         status,
         reserved_amount AS reservedAmount,
         invoiced_amount AS invoicedAmount
       FROM invoice_flow_allocations
       WHERE bank_flow_id = ?
       FOR UPDATE`,
      [bankFlowId],
    );
    const summary = calculateInvoiceAllocationSummary(flow.income, allocationRows);
    const requestedCents = resolveInvoiceRequestCents(
      amountMode,
      toCents(submittedRequestedAmount),
      summary.availableCents,
    );
    if (requestedCents <= 0 || requestedCents > summary.availableCents) {
      throw new InvoiceFlowConflictError(
        "FLOW_AMOUNT_INSUFFICIENT",
        summary.availableCents <= 0
          ? "流水当前没有剩余可开票金额"
          : `流水剩余可开票金额为 ¥${formatCents(summary.availableCents)}，不足本次申请金额`,
      );
    }

    const existingAllocation = allocationRows.find((row) => Number(row.requestId) === requestId);
    if (existingAllocation && existingAllocation.status !== "released") {
      throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "该申请已经占用其他流水");
    }
    if (existingAllocation) {
      await connection.execute(
        `UPDATE invoice_flow_allocations
         SET bank_flow_id = ?,
             status = 'reserved',
             reserved_amount = ?,
             invoiced_amount = 0.00,
             release_reason = NULL,
             reserved_at = NOW(),
             invoiced_at = NULL,
             released_at = NULL
         WHERE request_id = ?`,
        [bankFlowId, formatCents(requestedCents), requestId],
      );
    } else {
      await connection.execute(
        `INSERT INTO invoice_flow_allocations
           (request_id, bank_flow_id, status, reserved_amount, invoiced_amount)
         VALUES (?, ?, 'reserved', ?, 0.00)`,
        [requestId, bankFlowId, formatCents(requestedCents)],
      );
    }

    await connection.execute(
      `UPDATE invoice_flow_candidates
       SET is_selected = 0
       WHERE request_id = ?`,
      [requestId],
    );
    await connection.execute(
      `UPDATE invoice_flow_candidates
       SET is_selected = 1,
           pending_amount = ?,
           invoiced_amount = ?,
           available_amount = ?
       WHERE request_id = ?
         AND bank_flow_id = ?`,
      [
        formatCents(summary.pendingCents + requestedCents),
        formatCents(summary.invoicedCents),
        formatCents(summary.availableCents - requestedCents),
        requestId,
        bankFlowId,
      ],
    );
    await connection.execute(
      `UPDATE invoice_requests
       SET requested_amount = ?,
           amount_mode = ?,
           title = ?,
           tax_no = ?,
           applicant_phone = ?,
           applicant_email = ?,
           mailing_address = ?,
           remarks = ?,
           selected_bank_flow_id = ?,
           status = 'pending_review',
           failure_code = NULL,
           failure_message = NULL,
           matched_at = NOW()
       WHERE id = ?`,
      [
        formatCents(requestedCents),
        amountMode,
        title,
        taxNo,
        applicantPhone,
        applicantEmail,
        mailingAddress,
        remarks,
        bankFlowId,
        requestId,
      ],
    );
    await addStatusEvent(
      connection,
      requestId,
      request.status,
      "pending_review",
      actorId,
      `确认流水 ${flow.referenceNo}，预占 ¥${formatCents(requestedCents)}`,
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}

async function updateRequestAndTaskForManualRecognitionWait(
  connection: Awaited<ReturnType<typeof createMysqlConnection>>,
  request: InvoiceRequestRow,
  taskId: number,
  message: string,
) {
  await connection.beginTransaction();
  try {
    await connection.execute(
      `UPDATE invoice_requests
       SET status = 'waiting_recognition',
           failure_code = 'WAITING_RECOGNITION',
           failure_message = ?
       WHERE id = ?`,
      [message, request.id],
    );
    await connection.execute(
      `UPDATE invoice_match_tasks
       SET status = 'succeeded',
           system_error_count = 0,
           available_at = NOW(),
           lease_owner = NULL,
           lease_expires_at = NULL,
           last_error = ?,
           finished_at = NOW()
       WHERE id = ?`,
      [message, taskId],
    );
    if (request.status !== "waiting_recognition") {
      await addStatusEvent(connection, request.id, request.status, "waiting_recognition", null, message);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  }
}

export async function processInvoiceMatchTask(
  taskId: number,
  requestId: number,
  _attemptCount: number,
) {
  const connection = await createMysqlConnection();
  let connectionClosed = false;
  try {
    const request = await selectRequestById(connection, requestId);
    if (!request) {
      await connection.execute(
        `UPDATE invoice_match_tasks
         SET status = 'failed', last_error = '开票申请不存在', finished_at = NOW()
         WHERE id = ?`,
        [taskId],
      );
      return;
    }
    if (
      request.status === "pending_confirmation"
      || request.status === "pending_review"
      || request.status === "invoicing"
      || request.status === "invoice_success"
      || request.status === "cannot_invoice"
      || request.status === "match_failed"
      || request.status === "cancelled"
    ) {
      await connection.execute(
        `UPDATE invoice_match_tasks
         SET status = 'succeeded', lease_owner = NULL, lease_expires_at = NULL, finished_at = NOW()
         WHERE id = ?`,
        [taskId],
      );
      return;
    }

    const flowRows = await loadMatchingFlows(connection, request);
    const selectedBankFlowId = request.selectedBankFlowId === null
      ? null
      : Number(request.selectedBankFlowId);
    const decisionRows = request.lookupMode === "fuzzy" && selectedBankFlowId !== null
      ? flowRows.filter((row) => Number(row.bankFlowId) === selectedBankFlowId)
      : flowRows;
    const requestedCents = toCents(request.requestedAmount);
    await replaceCandidates(
      connection,
      requestId,
      flowRows,
      requestedCents,
      request.amountMode,
      selectedBankFlowId,
    );
    const eligibleRows = decisionRows.filter((row) =>
      evaluateCandidate(row, requestedCents, request.amountMode).isEligible,
    );
    const selectedEvaluation = selectedBankFlowId === null
      ? null
      : decisionRows
          .map((row) => evaluateCandidate(row, requestedCents, request.amountMode))
          .find((evaluation) => evaluation.exclusionCode === "FLOW_DETAIL_RECOGNITION") || null;

    if (request.lookupMode === "fuzzy" && selectedBankFlowId !== null && selectedEvaluation) {
      const failureMessage = selectedEvaluation.exclusionMessage || "该银行到账属于明细认账，不支持流水开票";
      await connection.beginTransaction();
      await connection.execute(
        `UPDATE invoice_flow_candidates
         SET is_selected = 0
         WHERE request_id = ?`,
        [requestId],
      );
      await connection.execute(
        `UPDATE invoice_requests
         SET selected_bank_flow_id = NULL,
             status = 'pending_confirmation',
             failure_code = 'FLOW_DETAIL_RECOGNITION',
             failure_message = ?,
             matched_at = NOW()
         WHERE id = ?`,
        [failureMessage, requestId],
      );
      await connection.execute(
        `UPDATE invoice_match_tasks
         SET status = 'succeeded',
             system_error_count = 0,
             lease_owner = NULL,
             lease_expires_at = NULL,
             last_error = ?,
             finished_at = NOW()
         WHERE id = ?`,
        [failureMessage, taskId],
      );
      await addStatusEvent(
        connection,
        requestId,
        request.status,
        "pending_confirmation",
        null,
        failureMessage,
      );
      await connection.commit();
      return;
    }

    if (shouldRequireFlowConfirmation(
      request.lookupMode,
      flowRows.length,
      eligibleRows.length,
      selectedBankFlowId !== null,
    )) {
      await connection.beginTransaction();
      await connection.execute(
        `UPDATE invoice_requests
         SET status = 'pending_confirmation',
             failure_code = NULL,
             failure_message = NULL,
             matched_at = NOW()
         WHERE id = ?`,
        [requestId],
      );
      await connection.execute(
        `UPDATE invoice_match_tasks
         SET status = 'succeeded',
             system_error_count = 0,
             lease_owner = NULL,
             lease_expires_at = NULL,
             last_error = NULL,
             finished_at = NOW()
         WHERE id = ?`,
        [taskId],
      );
      await addStatusEvent(
        connection,
        requestId,
        request.status,
        "pending_confirmation",
        null,
        `匹配到 ${flowRows.length} 条流水，等待人工确认`,
      );
      await connection.commit();
      return;
    }

    if (eligibleRows.length === 1) {
      await connection.end();
      connectionClosed = true;
      await reserveFlowForRequest(requestId, Number(eligibleRows[0]?.bankFlowId), null);
      const completionConnection = await createMysqlConnection();
      try {
        await completionConnection.execute(
          `UPDATE invoice_match_tasks
           SET status = 'succeeded',
               system_error_count = 0,
               lease_owner = NULL,
               lease_expires_at = NULL,
               last_error = NULL,
               finished_at = NOW()
           WHERE id = ?`,
          [taskId],
        );
      } finally {
        await completionConnection.end();
      }
      return;
    }

    const recognitionWaitRows = decisionRows.filter((row) =>
      resolveInvoiceFlowRecognitionSource(row) !== "detail"
    );
    if (shouldWaitForRecognition(recognitionWaitRows)) {
      const message = selectedBankFlowId === null
        ? "符合条件的银行流水尚未全部完成认账"
        : "已选择的银行流水尚未完成认账";
      await updateRequestAndTaskForManualRecognitionWait(connection, request, taskId, message);
      return;
    }

    const evaluatedRows = decisionRows.map((row) =>
      evaluateCandidate(row, requestedCents, request.amountMode),
    );
    const firstFailure = evaluatedRows.find((row) => row.exclusionMessage);
    const failureCode = firstFailure?.exclusionCode || "FLOW_NOT_FOUND";
    const failureStatus = failureCode === "FLOW_DETAIL_RECOGNITION" ? "cannot_invoice" : "match_failed";
    const failureMessage = firstFailure?.exclusionMessage || "未找到符合条件且可开票金额充足的银行流水";
    await connection.beginTransaction();
    await connection.execute(
      `UPDATE invoice_requests
       SET status = ?,
           failure_code = ?,
           failure_message = ?
       WHERE id = ?`,
      [failureStatus, failureCode, failureMessage, requestId],
    );
    await connection.execute(
      `UPDATE invoice_match_tasks
           SET status = 'succeeded',
           system_error_count = 0,
           lease_owner = NULL,
           lease_expires_at = NULL,
           last_error = ?,
           finished_at = NOW()
       WHERE id = ?`,
      [failureMessage, taskId],
    );
    await addStatusEvent(connection, requestId, request.status, failureStatus, null, failureMessage);
    await connection.commit();
  } finally {
    if (!connectionClosed) {
      await connection.end().catch(() => undefined);
    }
  }
}

export async function confirmInvoiceCandidate(
  requestId: number,
  bankFlowId: number,
  actorId: number,
  supplement?: InvoiceSupplementInput,
) {
  const detail = await getInvoiceRequestDetail(requestId);
  if (!detail) throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "开票申请不存在");
  if (detail.applicantId !== actorId) {
    throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "只能确认本人提交的开票申请");
  }
  await reserveFlowForRequest(requestId, bankFlowId, actorId, supplement);
  return getInvoiceRequestDetail(requestId);
}

export async function markInvoiceIssued(
  requestId: number,
  actorId: number,
  actorAccount: string,
  platformAllocations: InvoicePlatformAllocationInput[] = [],
) {
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const [requestRows] = await connection.query<InvoiceRequestRow[]>(
      `SELECT
         id,
         request_no AS requestNo,
         idempotency_key AS idempotencyKey,
         lookup_mode AS lookupMode,
         lookup_method AS lookupMethod,
         arrival_date AS arrivalDate,
         arrival_month AS arrivalMonth,
         account_name AS accountName,
         bank_name AS bankName,
         reference_no AS referenceNo,
         amount_mode AS amountMode,
         requested_amount AS requestedAmount,
         invoice_amount AS invoiceAmount,
         invoice_no AS invoiceNo,
         title,
         tax_no AS taxNo,
         applicant_id AS applicantId,
         applicant_name AS applicantName,
         applicant_phone AS applicantPhone,
         applicant_email AS applicantEmail,
         mailing_address AS mailingAddress,
         remarks,
         auto_fill_project_info_snapshot AS autoFillProjectInfoSnapshot,
         auto_fill_donation_date_snapshot AS autoFillDonationDateSnapshot,
         ticket_code_snapshot AS ticketCodeSnapshot,
         reviewer_mode_snapshot AS reviewerModeSnapshot,
         custom_reviewer_snapshot AS customReviewerSnapshot,
         payee_snapshot AS payeeSnapshot,
         reviewer_id AS reviewerId,
         reviewer_account AS reviewerAccount,
         selected_bank_flow_id AS selectedBankFlowId,
         status,
         failure_code AS failureCode,
         failure_message AS failureMessage,
         submitted_at AS submittedAt,
         matched_at AS matchedAt,
         invoiced_at AS invoicedAt
       FROM invoice_requests
       WHERE id = ?
       FOR UPDATE`,
      [requestId],
    );
    const request = requestRows[0];
    if (!request || !request.selectedBankFlowId) {
      throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "申请尚未匹配银行流水");
    }
    if (request.status === "invoice_success") {
      await connection.commit();
      return getInvoiceRequestDetail(requestId);
    }
    if (request.status !== "pending_review" && request.status !== "invoicing") {
      throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "当前申请不能确认开票");
    }

    const reservedCents = toCents(request.requestedAmount);
    const invoiceCents = reservedCents;
    if (invoiceCents <= 0) {
      throw new InvoiceFlowConflictError(
        "FLOW_AMOUNT_INSUFFICIENT",
        "申请开票金额必须大于0",
      );
    }

    const [flowRows] = await connection.query<FlowDbRow[]>(
      `SELECT
         flow.id,
         flow.bank_name AS bankName,
         flow.reference_no AS referenceNo,
         flow.transaction_time AS transactionTime,
         flow.counterparty_name AS counterpartyName,
         flow.income,
         flow.recognition_status AS recognitionStatus,
         ${FLOW_RECOGNITION_EVIDENCE_SELECT}
       FROM bank_flows flow
       WHERE flow.id = ?
       FOR UPDATE`,
      [request.selectedBankFlowId],
    );
    const flow = flowRows[0];
    if (!flow || flow.recognitionStatus !== "recognized") {
      throw new InvoiceFlowConflictError("FLOW_NOT_RECOGNIZED", "流水已不再是已认账状态，不能开票");
    }

    const [allocationRows] = await connection.query<AllocationDbRow[]>(
      `SELECT
         id,
         request_id AS requestId,
         bank_flow_id AS bankFlowId,
         status,
         reserved_amount AS reservedAmount,
         invoiced_amount AS invoicedAmount
       FROM invoice_flow_allocations
       WHERE bank_flow_id = ?
       FOR UPDATE`,
      [request.selectedBankFlowId],
    );
    const currentAllocation = allocationRows.find((row) => Number(row.requestId) === requestId);
    if (!currentAllocation || currentAllocation.status === "released") {
      throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "申请的流水金额预占已失效");
    }
    if (resolveInvoiceFlowRecognitionSource(flow) === "detail") {
      const failureMessage = "该银行到账属于明细认账，不支持流水开票";
      const releasedCents = toCents(currentAllocation.reservedAmount);
      await connection.execute(
        `UPDATE invoice_flow_allocations
         SET status = 'released',
             release_reason = ?,
             released_at = NOW()
         WHERE request_id = ?
           AND status IN ('reserved', 'invoicing')`,
        [failureMessage, requestId],
      );
      await connection.execute(
        `UPDATE invoice_flow_candidates
         SET is_selected = 0,
             is_eligible = 0,
             exclusion_code = 'FLOW_DETAIL_RECOGNITION',
             exclusion_message = ?,
             pending_amount = GREATEST(0.00, pending_amount - ?),
             available_amount = LEAST(
               GREATEST(0.00, flow_amount - invoiced_amount),
               available_amount + ?
             )
         WHERE request_id = ?
           AND bank_flow_id = ?`,
        [
          failureMessage,
          formatCents(releasedCents),
          formatCents(releasedCents),
          requestId,
          request.selectedBankFlowId,
        ],
      );
      await connection.execute(
        `UPDATE invoice_requests
         SET selected_bank_flow_id = NULL,
             status = 'pending_confirmation',
             failure_code = 'FLOW_DETAIL_RECOGNITION',
             failure_message = ?
         WHERE id = ?`,
        [failureMessage, requestId],
      );
      await addStatusEvent(
        connection,
        requestId,
        request.status,
        "pending_confirmation",
        actorId,
        failureMessage,
      );
      await connection.commit();
      throw new InvoiceFlowConflictError("FLOW_DETAIL_RECOGNITION", failureMessage);
    }
    const otherSummary = calculateInvoiceAllocationSummary(
      flow.income,
      allocationRows.filter((row) => Number(row.requestId) !== requestId),
    );
    if (invoiceCents > otherSummary.availableCents) {
      throw new InvoiceFlowConflictError(
        "FLOW_AMOUNT_INSUFFICIENT",
        `流水剩余可开票金额为 ¥${formatCents(otherSummary.availableCents)}`,
      );
    }

    const fundraisingPlatformOptions = await loadFlowFundraisingPlatformOptions(
      connection,
      Number(request.selectedBankFlowId),
    );
    let normalizedPlatformAllocations;
    try {
      normalizedPlatformAllocations = normalizeInvoicePlatformAllocations(
        fundraisingPlatformOptions,
        platformAllocations,
        formatCents(invoiceCents),
      );
    } catch (error) {
      if (error instanceof InvoicePlatformAllocationValidationError) {
        throw new InvoiceFlowConflictError("PLATFORM_ALLOCATION_INVALID", error.message);
      }
      throw error;
    }
    await saveInvoicePlatformAllocations(connection, requestId, normalizedPlatformAllocations);

    await connection.execute(
      `UPDATE invoice_flow_allocations
       SET status = 'invoiced',
           invoiced_amount = ?,
           invoiced_at = NOW()
       WHERE request_id = ?`,
      [formatCents(invoiceCents), requestId],
    );
    await connection.execute(
      `UPDATE invoice_flow_candidates
       SET pending_amount = GREATEST(0.00, pending_amount - ?),
           invoiced_amount = invoiced_amount + ?,
           available_amount = available_amount + ?
       WHERE request_id = ?
         AND bank_flow_id = ?`,
      [
        formatCents(reservedCents),
        formatCents(invoiceCents),
        formatCents(reservedCents - invoiceCents),
        requestId,
        request.selectedBankFlowId,
      ],
    );
    const invoiceNo = request.invoiceNo || formatSimulatedInvoiceNo();
    await connection.execute(
      `UPDATE invoice_requests
       SET status = 'invoice_success',
           invoice_amount = ?,
           invoice_no = ?,
           reviewer_id = ?,
           reviewer_account = ?,
           reviewed_at = COALESCE(reviewed_at, NOW()),
           invoiced_at = NOW(),
           failure_code = NULL,
           failure_message = NULL
       WHERE id = ?`,
      [formatCents(invoiceCents), invoiceNo, actorId, actorAccount, requestId],
    );
    await addStatusEvent(
      connection,
      requestId,
      request.status,
      "invoice_success",
      actorId,
      `确认开票 ¥${formatCents(invoiceCents)}`,
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
  return getInvoiceRequestDetail(requestId);
}

export async function rejectInvoiceReview(requestId: number, actorId: number) {
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const request = await selectRequestByIdForUpdate(connection, requestId);
    if (!request || !request.selectedBankFlowId) {
      throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "申请尚未匹配银行流水");
    }
    if (request.status !== "pending_review") {
      throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "当前申请不能驳回，请刷新后重试");
    }

    const [allocationRows] = await connection.query<AllocationDbRow[]>(
      `SELECT
         id,
         request_id AS requestId,
         bank_flow_id AS bankFlowId,
         status,
         reserved_amount AS reservedAmount,
         invoiced_amount AS invoicedAmount
       FROM invoice_flow_allocations
       WHERE request_id = ?
       LIMIT 1
       FOR UPDATE`,
      [requestId],
    );
    const allocation = allocationRows[0];
    if (
      !allocation
      || Number(allocation.bankFlowId) !== Number(request.selectedBankFlowId)
      || allocation.status !== "reserved"
    ) {
      throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "申请的流水金额预占已失效");
    }

    const reservedCents = toCents(allocation.reservedAmount);
    await connection.execute(
      `UPDATE invoice_flow_allocations
       SET status = 'released',
           release_reason = '开票审核驳回',
           released_at = NOW()
       WHERE request_id = ?
         AND status = 'reserved'`,
      [requestId],
    );
    await connection.execute(
      `UPDATE invoice_flow_candidates
       SET available_amount = LEAST(
             GREATEST(0.00, flow_amount - invoiced_amount),
             available_amount + ?
           ),
           pending_amount = GREATEST(0.00, pending_amount - ?),
           is_selected = 0
       WHERE request_id = ?
         AND bank_flow_id = ?`,
      [
        formatCents(reservedCents),
        formatCents(reservedCents),
        requestId,
        request.selectedBankFlowId,
      ],
    );
    await connection.execute(
      `UPDATE invoice_flow_candidates
       SET is_selected = 0
       WHERE request_id = ?`,
      [requestId],
    );
    const [requestUpdate] = await connection.execute<ResultSetHeader>(
      `UPDATE invoice_requests
       SET selected_bank_flow_id = NULL,
           status = 'pending_confirmation',
           failure_code = NULL,
           failure_message = NULL
       WHERE id = ?
         AND status = 'pending_review'`,
      [requestId],
    );
    if (requestUpdate.affectedRows !== 1) {
      throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "申请状态已变化，请刷新后重试");
    }
    await addStatusEvent(
      connection,
      requestId,
      "pending_review",
      "pending_confirmation",
      actorId,
      `驳回开票，释放流水预占 ¥${formatCents(reservedCents)}`,
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
  return getInvoiceRequestDetail(requestId);
}

export async function cancelInvoiceRequest(requestId: number, actorId: number) {
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const request = await selectRequestByIdForUpdate(connection, requestId);
    if (!request) {
      throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "开票申请不存在");
    }
    if (request.applicantId !== actorId) {
      throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "只能取消本人提交的开票请求");
    }
    if (request.status === "cancelled") {
      await connection.commit();
      return getInvoiceRequestDetail(requestId);
    }
    if (request.status !== "waiting_recognition" && request.status !== "pending_confirmation") {
      throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "当前申请不能取消，请刷新后重试");
    }
    const previousStatus = request.status;

    const [taskRows] = await connection.query<MatchTaskDbRow[]>(
      `SELECT id, status
       FROM invoice_match_tasks
       WHERE request_id = ?
       LIMIT 1
       FOR UPDATE`,
      [requestId],
    );
    const task = taskRows[0];
    if (task?.status === "running") {
      throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "系统正在校验该流水，请稍后重试");
    }

    await connection.execute(
      `UPDATE invoice_flow_allocations
       SET status = 'released',
           release_reason = '申请人取消开票请求',
           released_at = NOW()
       WHERE request_id = ?
         AND status IN ('reserved', 'invoicing')`,
      [requestId],
    );
    await connection.execute(
      `UPDATE invoice_flow_candidates
       SET is_selected = 0
       WHERE request_id = ?`,
      [requestId],
    );
    const [requestUpdate] = await connection.execute<ResultSetHeader>(
      `UPDATE invoice_requests
       SET status = 'cancelled',
           selected_bank_flow_id = NULL,
           failure_code = NULL,
           failure_message = NULL
       WHERE id = ?
         AND status IN ('waiting_recognition', 'pending_confirmation')`,
      [requestId],
    );
    if (requestUpdate.affectedRows !== 1) {
      throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "申请状态已变化，请刷新后重试");
    }
    if (task) {
      await connection.execute(
        `UPDATE invoice_match_tasks
         SET status = 'succeeded',
             lease_owner = NULL,
             lease_expires_at = NULL,
             last_error = '申请人已取消开票请求',
             finished_at = NOW()
         WHERE id = ?`,
        [task.id],
      );
    }
    await addStatusEvent(
      connection,
      requestId,
      previousStatus,
      "cancelled",
      actorId,
      "申请人取消开票请求",
    );
    await connection.commit();
    return getInvoiceRequestDetail(requestId);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}

async function queueInvoiceFlowTask(input: {
  requestId: number;
  actorId: number;
  expectedStatus: "waiting_recognition" | "match_failed";
  eventReason: string;
}) {
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const [requestRows] = await connection.query<Array<RowDataPacket & {
      id: number;
      applicantId: number;
      status: InvoiceRequestStatus;
    }>>(
      `SELECT
         id,
         applicant_id AS applicantId,
         status
       FROM invoice_requests
       WHERE id = ?
       FOR UPDATE`,
      [input.requestId],
    );
    const request = requestRows[0];
    if (!request) throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "开票申请不存在");
    if (Number(request.applicantId) !== input.actorId) {
      throw new InvoiceFlowConflictError(
        "REQUEST_STATE_CHANGED",
        input.expectedStatus === "waiting_recognition"
          ? "只能复查本人提交的开票申请"
          : "只能重试本人提交的开票申请",
      );
    }
    if (request.status !== input.expectedStatus) {
      throw new InvoiceFlowConflictError(
        "REQUEST_STATE_CHANGED",
        input.expectedStatus === "waiting_recognition"
          ? "当前申请不需要认账复查"
          : "当前申请不需要重新匹配",
      );
    }

    const [taskRows] = await connection.query<Array<RowDataPacket & {
      id: number;
      status: MatchTaskDbRow["status"];
    }>>(
      `SELECT id, status
       FROM invoice_match_tasks
       WHERE request_id = ?
       LIMIT 1
       FOR UPDATE`,
      [input.requestId],
    );
    const task = taskRows[0];
    if (!task) throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "开票查找任务不存在");
    if (task.status === "running") {
      throw new InvoiceFlowConflictError("REQUEST_STATE_CHANGED", "系统正在校验该流水，请稍后重试");
    }

    await connection.execute(
      `UPDATE invoice_requests
       SET status = 'queued', failure_code = NULL, failure_message = NULL
       WHERE id = ?`,
      [input.requestId],
    );
    await connection.execute(
      `UPDATE invoice_match_tasks
       SET status = 'queued',
           attempt_count = 0,
           system_error_count = 0,
           available_at = NOW(),
           lease_owner = NULL,
           lease_expires_at = NULL,
           last_error = NULL,
           finished_at = NULL
       WHERE id = ?`,
      [task.id],
    );
    await addStatusEvent(
      connection,
      input.requestId,
      request.status,
      "queued",
      input.actorId,
      input.eventReason,
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}

export async function recheckInvoiceRecognition(requestId: number, actorId: number) {
  return queueInvoiceFlowTask({
    requestId,
    actorId,
    expectedStatus: "waiting_recognition",
    eventReason: "人工启动认账复查",
  });
}

export async function retryInvoiceMatch(requestId: number, actorId: number) {
  return queueInvoiceFlowTask({
    requestId,
    actorId,
    expectedStatus: "match_failed",
    eventReason: "人工重新匹配",
  });
}
