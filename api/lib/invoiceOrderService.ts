import { loadGongyiLines, matchGongyiLines } from "./gongyiBaobeiOrderMatch";
import { createHash } from "node:crypto";
import { allocateInvoiceRequestNo, InvoiceRequestSequenceExhaustedError } from "./invoiceRequestNo";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { createMysqlConnection } from "../queries/connection";
import { formatCents, toCents } from "./invoiceAmounts";
import { formatSimulatedInvoiceNo } from "./invoiceNumber";
import {
  displayInvoiceOrderDescriptionFieldName,
  resolveInvoiceOrderDescriptionFieldName,
} from "./invoiceOrderDescriptionField";
import { evaluateInvoiceOrder } from "./invoiceOrderEligibility";
import {
  labelInvoiceOrderIdentifiers,
  normalizeInvoiceOrderInputs,
} from "./invoiceOrderIdentifiers";
import { lookupInvoiceOrderClaimHints, lookupInvoiceOrders } from "./invoiceOrderLookup";
import {
  decideInvoiceOrderMatchFinalization,
  isInvoiceOrderConfirmationStatus,
} from "./invoiceOrderMatchDecision";
import {
  InvoiceOrderSelectionValidationError,
  validateInvoiceOrderSelections,
  type InvoiceOrderSelection,
} from "./invoiceOrderSelections";
import {
  getInvoiceOrderRetentionCutoffDate,
  isInvoiceOrderPartitionRetained,
  isMonthlyArchiveTableRetained,
} from "./invoiceOrderRetention";
import { formatInvoiceOrderPlatformProject } from "./invoiceOrderRemarks";
import { collectInvoiceOrderPlatformProjectNames } from "./invoiceOrderPlatformProjects";
import {
  INVOICE_ONLY_ORDER_SOURCE,
  RECOGNITION_ORDER_SOURCE,
  invoiceOrderDetailKey,
  type InvoiceOrderSourceType,
} from "./invoiceOrderSource";
import { runWithCrossAppDbHeavyLock } from "./crossAppDbHeavyLock";
import {
  InvoicePlatformAllocationValidationError,
  normalizeInvoicePlatformAllocations,
  resolveFundraisingPlatformOptions,
  saveInvoicePlatformAllocations,
  type InvoicePlatformAllocationInput,
} from "./invoicePlatformAllocations";
import { loadTicketInformationSettingsSnapshot } from "./ticketSettings";

type Connection = Awaited<ReturnType<typeof createMysqlConnection>>;
type RequestStatus =
  | "queued"
  | "matching"
  | "pending_confirmation"
  | "pending_review"
  | "invoicing"
  | "invoice_success"
  | "match_failed"
  | "cancelled";

type OrderRequestRow = RowDataPacket & {
  id: number;
  requestNo: string;
  idempotencyKey: string;
  invoiceMethod: "order" | "bytedance" | "gongyi_baobei";
  bytedanceRuleIds: number[] | null;
  lookupMode: "exact";
  lookupMethod: "order_numbers";
  amountMode: "specified";
  requestedAmount: string;
  invoiceAmount: string;
  invoiceNo: string | null;
  title: string;
  taxNo: string;
  applicantId: number;
  applicantName: string;
  applicantPhone: string;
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
  status: RequestStatus;
  failureCode: string | null;
  failureMessage: string | null;
  submittedAt: string;
  matchedAt: string | null;
  invoicedAt: string | null;
};

type InputRow = RowDataPacket & {
  id: number;
  requestId: number;
  inputOrderNo: string;
  rankOrder: number;
};

type CandidateRow = RowDataPacket & {
  id: number;
  requestId: number;
  requestInputId: number;
  inputOrderNo: string;
  billDetailId: number;
  orderFileId: number;
  sourceTable: string;
  sourceType: InvoiceOrderSourceType;
  partitionDate: string;
  ruleId: number | null;
  ruleName: string;
  detailPackageType: string | null;
  billNo: string | null;
  billDate: string;
  description: string;
  descriptionFieldName: string | null;
  orderAmount: string;
  refundAmount: string;
  matchResultId: number | null;
  ruleItemId: number | null;
  operationStatus: string;
  lifecycleStatus: string;
  splitChildCount: number;
  splitRecognizedChildCount: number;
  identifierSnapshot: unknown;
  recognitionProjectSnapshot: unknown;
  isEligible: number;
  exclusionCode: string | null;
  exclusionMessage: string | null;
  isSelected: number;
};

type AllocationRow = RowDataPacket & {
  id: number;
  requestId: number;
  billDetailId: number;
  orderFileId: number;
  sourceTable: string;
  sourceType: InvoiceOrderSourceType;
  partitionDate: string;
  billNo: string | null;
  billDate: string;
  description: string;
  descriptionFieldName: string | null;
  status: "reserved" | "invoiced" | "released";
  reservedAmount: string;
  invoicedAmount: string;
  identifierSnapshot: unknown;
  recognitionProjectSnapshot: unknown;
  releaseReason: string | null;
};

type ClaimRow = {
  sourceType: InvoiceOrderSourceType;
  billDetailId: number;
  requestId: number;
  allocationId: number;
  status: "reserved" | "invoiced" | "refunded";
};

type LiveOrderFact = {
  parentId?: number | null;
  id: number;
  orderFileId: number;
  sourceTable: string;
  sourceType: InvoiceOrderSourceType;
  partitionDate: string;
  ruleId: number | null;
  ruleName: string | null;
  detailPackageType: string | null;
  billNo: string | null;
  billDate: string;
  description: string | null;
  descriptionFieldName: string;
  totalAmount: string;
  refundAmount: string;
  matchResultId: number | null;
  ruleItemId: number | null;
  operationStatus: string;
  lifecycleStatus: string;
  splitChildCount: number;
  splitRecognizedChildCount: number;
};

export type CreateInvoiceOrderRequestInput = {
  idempotencyKey: string;
  orderNos: string[];
  title: string;
  taxNo: string;
  applicantId: number;
  applicantName: string;
  applicantPhone: string;
  applicantEmail?: string;
  mailingAddress?: string;
  remarks?: string;
};

export type { InvoiceOrderSelection } from "./invoiceOrderSelections";

export class InvoiceOrderConflictError extends Error {
  constructor(
    public readonly code:
      | "REQUEST_STATE_CHANGED"
      | "ORDER_NOT_FOUND"
      | "ORDER_NOT_ELIGIBLE"
      | "ORDER_ALREADY_CLAIMED"
      | "ORDER_SELECTION_INVALID"
      | "PLATFORM_ALLOCATION_INVALID",
    message: string,
  ) {
    super(message);
  }
}

function cleanOptional(value: string | null | undefined) {
  const cleaned = String(value ?? "").trim();
  return cleaned || null;
}

function sourceDetailCondition(
  rows: Array<{ sourceType: InvoiceOrderSourceType; billDetailId: string | number }>,
  tableAlias = "",
) {
  if (rows.length === 0) throw new Error("订单明细来源条件不能为空");
  const prefix = tableAlias ? `${tableAlias}.` : "";
  const idsBySource = new Map<InvoiceOrderSourceType, number[]>();
  for (const row of rows) {
    const ids = idsBySource.get(row.sourceType) ?? [];
    const detailId = Number(row.billDetailId);
    if (!ids.includes(detailId)) ids.push(detailId);
    idsBySource.set(row.sourceType, ids);
  }
  return {
    sql: Array.from(idsBySource.entries()).map(([, ids]) => (
      `(${prefix}source_type = ? AND ${prefix}bill_detail_id IN (${ids.map(() => "?").join(", ")}))`
    )).join(" OR "),
    params: Array.from(idsBySource.entries()).flatMap(([sourceType, ids]) => [sourceType, ...ids]),
  };
}

function jsonArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function assertDetailTable(tableName: string) {
  if (tableName !== "bill_details" && !/^bill_details_archive_\d{6}$/.test(tableName)) {
    throw new Error("订单明细来源表名称异常");
  }
}

async function listDetailTables(connection: Connection, preferredTable: string) {
  assertDetailTable(preferredTable);
  const cutoffDate = getInvoiceOrderRetentionCutoffDate();
  const [rows] = await connection.query<Array<RowDataPacket & { tableName: string }>>(
    `SELECT table_name AS tableName
     FROM information_schema.tables
     WHERE table_schema = DATABASE()
       AND table_name REGEXP '^bill_details_archive_[0-9]{6}$'
     ORDER BY table_name DESC`,
  );
  const availableTables = new Set([
    "bill_details",
    ...rows
      .map((row) => String(row.tableName))
      .filter((tableName) => isMonthlyArchiveTableRetained(tableName, cutoffDate)),
  ]);
  return Array.from(new Set([
    preferredTable,
    "bill_details",
    ...availableTables,
  ])).filter((tableName) => availableTables.has(tableName));
}

async function loadLiveOrderFact(
  connection: Connection,
  billDetailId: number,
  preferredTable: string,
  sourceType: InvoiceOrderSourceType,
) {
  if (sourceType === INVOICE_ONLY_ORDER_SOURCE) {
    const [rows] = await connection.query<Array<RowDataPacket & LiveOrderFact>>(
      `SELECT
         detail.id,
         detail.order_file_id AS orderFileId,
         'invoice_only_order_details' AS sourceTable,
         'invoice_only' AS sourceType,
         DATE(detail.order_datetime) AS partitionDate,
         file.rule_id AS ruleId,
         rule.rule_name AS ruleName,
         '不认账' AS detailPackageType,
         detail.bill_no AS billNo,
         DATE(detail.order_datetime) AS billDate,
         detail.description,
         rule.description_field AS descriptionFieldName,
         detail.total_amount AS totalAmount,
         0.00 AS refundAmount,
         NULL AS matchResultId,
         NULL AS ruleItemId,
         'active' AS operationStatus,
         'normal' AS lifecycleStatus,
         0 AS splitChildCount,
         0 AS splitRecognizedChildCount
       FROM invoice_only_order_details detail
       INNER JOIN invoice_only_order_files file ON file.id = detail.order_file_id
       INNER JOIN invoice_only_rules rule ON rule.id = file.rule_id
       WHERE detail.id = ?
       LIMIT 1
       FOR UPDATE`,
      [billDetailId],
    );
    return rows[0] ?? null;
  }
  for (const tableName of await listDetailTables(connection, preferredTable)) {
    const [rows] = await connection.query<Array<RowDataPacket & Omit<
      LiveOrderFact,
      "sourceTable" | "sourceType" | "descriptionFieldName" | "splitChildCount" | "splitRecognizedChildCount"
    > & { rawData: unknown; keywordField: string | null }>>(
      `SELECT
         bd.id,
         bd.split_source_detail_id AS parentId,
         bd.order_file_id AS orderFileId,
         bd.partition_date AS partitionDate,
         COALESCE(bd.rule_id, ofl.rule_id) AS ruleId,
         rr.rule_name AS ruleName,
         ofl.detail_package_type AS detailPackageType,
         bd.bill_no AS billNo,
         bd.bill_date AS billDate,
         bd.description,
         bd.raw_data AS rawData,
         item.keyword_field AS keywordField,
         bd.total_amount AS totalAmount,
         bd.refund_amount_snapshot AS refundAmount,
         bd.match_result_id AS matchResultId,
         bd.rule_item_id AS ruleItemId,
         bd.operation_status AS operationStatus,
         bd.lifecycle_status AS lifecycleStatus
       FROM ${tableName} bd
       LEFT JOIN order_files ofl ON ofl.id = bd.order_file_id
       LEFT JOIN recognition_rules rr ON rr.id = COALESCE(bd.rule_id, ofl.rule_id)
       LEFT JOIN rule_items item ON item.id = bd.rule_item_id
       WHERE bd.id = ?
       LIMIT 1
       FOR UPDATE`,
      [billDetailId],
    );
    const row = rows[0];
    if (!row) continue;
    const [splitRows] = await connection.query<Array<RowDataPacket & { matchResultId: number | null }>>(
      `SELECT match_result_id AS matchResultId
       FROM ${tableName}
       WHERE split_source_detail_id = ?
       FOR UPDATE`,
      [billDetailId],
    );
    const { rawData, keywordField, ...fact } = row;
    return {
      ...fact,
      sourceTable: tableName,
      sourceType: RECOGNITION_ORDER_SOURCE,
      descriptionFieldName: resolveInvoiceOrderDescriptionFieldName({
        description: row.description,
        keywordField,
        rawData,
      }),
      splitChildCount: splitRows.length,
      splitRecognizedChildCount: splitRows.filter((item) => Number(item.matchResultId || 0) > 0).length,
    } as LiveOrderFact;
  }
  return null;
}

async function addStatusEvent(
  connection: Connection,
  requestId: number,
  fromStatus: string | null,
  toStatus: string,
  actorId: number | null,
  reason: string,
) {
  await connection.execute(
    `INSERT INTO invoice_status_events
       (request_id, from_status, to_status, actor_id, reason)
     VALUES (?, ?, ?, ?, ?)`,
    [requestId, fromStatus, toStatus, actorId, reason],
  );
}

async function selectOrderRequest(connection: Connection, requestId: number, forUpdate = false) {
  const [rows] = await connection.query<OrderRequestRow[]>(
    `SELECT
       id,
       request_no AS requestNo,
       idempotency_key AS idempotencyKey,
       invoice_method AS invoiceMethod,
       bytedance_rule_ids AS bytedanceRuleIds,
       lookup_mode AS lookupMode,
       lookup_method AS lookupMethod,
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
       status,
       failure_code AS failureCode,
       failure_message AS failureMessage,
       submitted_at AS submittedAt,
       matched_at AS matchedAt,
       invoiced_at AS invoicedAt
     FROM invoice_requests
     WHERE id = ? AND invoice_method IN ('order', 'bytedance', 'gongyi_baobei')
     LIMIT 1${forUpdate ? " FOR UPDATE" : ""}`,
    [requestId],
  );
  return rows[0] ?? null;
}

function publicRequest(row: OrderRequestRow) {
  return {
    id: Number(row.id),
    requestNo: row.requestNo,
    invoiceMethod: row.invoiceMethod,
    lookupMode: row.lookupMode,
    lookupMethod: row.lookupMethod,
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
    status: row.status,
    failureCode: row.failureCode,
    failureMessage: row.failureMessage,
    submittedAt: row.submittedAt,
    matchedAt: row.matchedAt,
    invoicedAt: row.invoicedAt,
    refundResultId: null,
    redFlushedAt: null,
    arrivalDate: null,
    arrivalMonth: null,
    accountName: null,
    bankName: null,
    referenceNo: null,
    selectedBankFlowId: null,
    selectedTransactionTime: null,
    selectedCounterpartyName: null,
    flowAmount: 0,
    pendingAmount: 0,
    invoicedFlowAmount: 0,
    availableAmount: 0,
  };
}

async function loadBytedanceDonations(connection: Connection, requestId: number) {
  type Donation = { donationNo: string; amount: string };
  const [bills] = await connection.query<Array<RowDataPacket & { billId: string; donations: Donation[] | string }>>(
    `SELECT bill_id AS billId, donations FROM bytedance_invoice_bill_details WHERE request_id = ? ORDER BY bill_id`,
    [requestId],
  );
  return bills.flatMap(bill => {
    const lines: Donation[] = typeof bill.donations === "string" ? JSON.parse(bill.donations) : bill.donations;
    return lines.map(line => ({ ...line, billId: bill.billId }));
  });
}

async function loadInputs(connection: Connection, requestId: number, forUpdate = false) {
  const [rows] = await connection.query<InputRow[]>(
    `SELECT
       id,
       request_id AS requestId,
       input_order_no AS inputOrderNo,
       rank_order AS rankOrder
     FROM invoice_order_request_inputs
     WHERE request_id = ?
     ORDER BY rank_order, id${forUpdate ? " FOR UPDATE" : ""}`,
    [requestId],
  );
  return rows;
}

async function loadCandidates(connection: Connection, requestId: number, forUpdate = false) {
  const [rows] = await connection.query<CandidateRow[]>(
    `SELECT
       candidate.id,
       candidate.request_id AS requestId,
       candidate.request_input_id AS requestInputId,
       input.input_order_no AS inputOrderNo,
       candidate.bill_detail_id AS billDetailId,
       candidate.order_file_id AS orderFileId,
       candidate.source_table AS sourceTable,
       candidate.source_type AS sourceType,
       candidate.partition_date AS partitionDate,
       candidate.rule_id AS ruleId,
       candidate.rule_name AS ruleName,
       candidate.detail_package_type AS detailPackageType,
       candidate.bill_no AS billNo,
       candidate.bill_date AS billDate,
       candidate.description,
       candidate.description_field_name AS descriptionFieldName,
       candidate.order_amount AS orderAmount,
       candidate.refund_amount AS refundAmount,
       candidate.match_result_id AS matchResultId,
       candidate.rule_item_id AS ruleItemId,
       candidate.operation_status AS operationStatus,
       candidate.lifecycle_status AS lifecycleStatus,
       candidate.split_child_count AS splitChildCount,
       candidate.split_recognized_child_count AS splitRecognizedChildCount,
       candidate.identifier_snapshot AS identifierSnapshot,
       candidate.recognition_project_snapshot AS recognitionProjectSnapshot,
       candidate.is_eligible AS isEligible,
       candidate.exclusion_code AS exclusionCode,
       candidate.exclusion_message AS exclusionMessage,
       candidate.is_selected AS isSelected
     FROM invoice_order_candidates candidate
     INNER JOIN invoice_order_request_inputs input ON input.id = candidate.request_input_id
     WHERE candidate.request_id = ?
     ORDER BY input.rank_order, candidate.id${forUpdate ? " FOR UPDATE" : ""}`,
    [requestId],
  );
  return rows;
}

async function loadAllocations(connection: Connection, requestId: number, forUpdate = false) {
  const [rows] = await connection.query<AllocationRow[]>(
    `SELECT
       id,
       request_id AS requestId,
       bill_detail_id AS billDetailId,
       order_file_id AS orderFileId,
       source_table AS sourceTable,
       source_type AS sourceType,
       partition_date AS partitionDate,
       bill_no AS billNo,
       bill_date AS billDate,
       description,
       description_field_name AS descriptionFieldName,
       status,
       reserved_amount AS reservedAmount,
       invoiced_amount AS invoicedAmount,
       identifier_snapshot AS identifierSnapshot,
       recognition_project_snapshot AS recognitionProjectSnapshot,
       release_reason AS releaseReason
     FROM invoice_order_allocations
     WHERE request_id = ?
     ORDER BY id${forUpdate ? " FOR UPDATE" : ""}`,
    [requestId],
  );
  return rows;
}

async function loadIdentifierFieldSnapshots(
  connection: Connection,
  rows: Array<{ orderFileId: number; sourceType: InvoiceOrderSourceType }>,
) {
  const snapshots = new Map<string, unknown>();
  for (const sourceType of [RECOGNITION_ORDER_SOURCE, INVOICE_ONLY_ORDER_SOURCE] as const) {
    const orderFileIds = Array.from(new Set(rows
      .filter((row) => row.sourceType === sourceType)
      .map((row) => Number(row.orderFileId))
      .filter((id) => Number.isInteger(id) && id > 0)));
    if (orderFileIds.length === 0) continue;
    const placeholders = orderFileIds.map(() => "?").join(", ");
    const tableName = sourceType === INVOICE_ONLY_ORDER_SOURCE
      ? "invoice_only_order_files"
      : "order_files";
    const [snapshotRows] = await connection.query<Array<RowDataPacket & {
      orderFileId: number;
      fieldSnapshot: unknown;
    }>>(
      `SELECT
         id AS orderFileId,
         invoice_order_no_field_snapshot AS fieldSnapshot
       FROM ${tableName}
       WHERE id IN (${placeholders})`,
      orderFileIds,
    );
    for (const row of snapshotRows) {
      snapshots.set(invoiceOrderDetailKey(sourceType, row.orderFileId), row.fieldSnapshot);
    }
  }
  return snapshots;
}

async function loadLegacyDescriptionFieldNames(
  connection: Connection,
  rows: Array<{
    billDetailId: number;
    sourceTable: string;
    sourceType: InvoiceOrderSourceType;
    descriptionFieldName: string | null;
  }>,
) {
  const unresolvedIds = new Set(rows
    .filter((row) => (
      row.sourceType === RECOGNITION_ORDER_SOURCE
      && !String(row.descriptionFieldName || "").trim()
    ))
    .map((row) => Number(row.billDetailId))
    .filter((id) => Number.isInteger(id) && id > 0));
  const resolved = new Map<string, string>();
  if (unresolvedIds.size === 0) return resolved;

  const [tableRows] = await connection.query<Array<RowDataPacket & { tableName: string }>>(
    `SELECT table_name AS tableName
     FROM information_schema.tables
     WHERE table_schema = DATABASE()
       AND (table_name = 'bill_details' OR table_name REGEXP '^bill_details_archive_[0-9]{6}$')
     ORDER BY table_name DESC`,
  );
  const availableTables = new Set(tableRows
    .map((row) => String(row.tableName || ""))
    .filter((tableName) => tableName === "bill_details" || /^bill_details_archive_\d{6}$/.test(tableName)));
  const preferredTables = rows
    .map((row) => String(row.sourceTable || ""))
    .filter((tableName) => availableTables.has(tableName));
  const sourceTables = Array.from(new Set([
    ...preferredTables,
    "bill_details",
    ...availableTables,
  ])).filter((tableName) => availableTables.has(tableName));

  for (const tableName of sourceTables) {
    const ids = Array.from(unresolvedIds);
    if (ids.length === 0) break;
    const placeholders = ids.map(() => "?").join(", ");
    const [facts] = await connection.query<Array<RowDataPacket & {
      id: number;
      description: string | null;
      rawData: unknown;
      keywordField: string | null;
    }>>(
      `SELECT
         detail.id,
         detail.description,
         detail.raw_data AS rawData,
         item.keyword_field AS keywordField
       FROM ${tableName} detail
       LEFT JOIN rule_items item ON item.id = detail.rule_item_id
       WHERE detail.id IN (${placeholders})`,
      ids,
    );
    for (const fact of facts) {
      const detailId = Number(fact.id);
      resolved.set(invoiceOrderDetailKey(RECOGNITION_ORDER_SOURCE, detailId), resolveInvoiceOrderDescriptionFieldName({
        description: fact.description,
        keywordField: fact.keywordField,
        rawData: fact.rawData,
      }));
      unresolvedIds.delete(detailId);
    }
  }
  return resolved;
}

async function loadCandidatePlatformProjectNames(
  connection: Connection,
  candidates: CandidateRow[],
) {
  const resultIdsByCandidate = new Map<number, number[]>();
  for (const candidate of candidates) {
    const resultId = Number(candidate.matchResultId || 0);
    resultIdsByCandidate.set(Number(candidate.id), resultId ? [resultId] : []);
  }

  const splitCandidatesBySource = new Map<string, CandidateRow[]>();
  for (const candidate of candidates) {
    if (Number(candidate.splitChildCount || 0) <= 0) continue;
    const sourceTable = String(candidate.sourceTable || "");
    const sourceCandidates = splitCandidatesBySource.get(sourceTable) ?? [];
    sourceCandidates.push(candidate);
    splitCandidatesBySource.set(sourceTable, sourceCandidates);
  }
  for (const [sourceTable, sourceCandidates] of splitCandidatesBySource) {
    assertDetailTable(sourceTable);
    const detailIds = Array.from(new Set(sourceCandidates.map((candidate) => Number(candidate.billDetailId))));
    if (detailIds.length === 0) continue;
    const placeholders = detailIds.map(() => "?").join(", ");
    const [rows] = await connection.query<Array<RowDataPacket & {
      sourceDetailId: number;
      matchResultId: number | null;
    }>>(
      `SELECT split_source_detail_id AS sourceDetailId, match_result_id AS matchResultId
       FROM ${sourceTable}
       WHERE split_source_detail_id IN (${placeholders})
         AND match_result_id IS NOT NULL
       ORDER BY id`,
      detailIds,
    );
    const splitResultIdsByDetail = new Map<number, number[]>();
    for (const row of rows) {
      const detailId = Number(row.sourceDetailId);
      const resultId = Number(row.matchResultId || 0);
      if (!resultId) continue;
      const resultIds = splitResultIdsByDetail.get(detailId) ?? [];
      if (!resultIds.includes(resultId)) resultIds.push(resultId);
      splitResultIdsByDetail.set(detailId, resultIds);
    }
    for (const candidate of sourceCandidates) {
      const candidateId = Number(candidate.id);
      const resultIds = resultIdsByCandidate.get(candidateId) ?? [];
      for (const resultId of splitResultIdsByDetail.get(Number(candidate.billDetailId)) ?? []) {
        if (!resultIds.includes(resultId)) resultIds.push(resultId);
      }
      resultIdsByCandidate.set(candidateId, resultIds);
    }
  }

  const resultIds = Array.from(new Set(Array.from(resultIdsByCandidate.values()).flat()));
  const platformProjectNameByResult = new Map<number, string | null>();
  if (resultIds.length > 0) {
    const placeholders = resultIds.map(() => "?").join(", ");
    const [rows] = await connection.query<Array<RowDataPacket & {
      id: number;
      platformProjectName: string | null;
    }>>(
      `SELECT id, platform_project_name AS platformProjectName
       FROM match_results
       WHERE id IN (${placeholders})`,
      resultIds,
    );
    for (const row of rows) {
      platformProjectNameByResult.set(Number(row.id), row.platformProjectName);
    }
  }

  return new Map(candidates.map((candidate) => {
    const candidateId = Number(candidate.id);
    return [candidateId, collectInvoiceOrderPlatformProjectNames(
      resultIdsByCandidate.get(candidateId) ?? [],
      platformProjectNameByResult,
    )] as const;
  }));
}

async function loadOrderFundraisingPlatformOptions(
  connection: Connection,
  candidates: CandidateRow[],
) {
  const platformProjectNames = await loadCandidatePlatformProjectNames(connection, candidates);
  return resolveFundraisingPlatformOptions(
    connection,
    candidates
      .filter((candidate) => Boolean(candidate.isSelected))
      .flatMap((candidate) => platformProjectNames.get(Number(candidate.id)) || []),
  );
}

async function loadCurrentOrderRemarkNames(connection: Connection, requestId: number) {
  const [rows] = await connection.query<Array<RowDataPacket & {
    incomeProject: string | null;
    platformProjectName: string | null;
    platformProjectDisplayName: string | null;
  }>>(
    `SELECT
       result.income_project AS incomeProject,
       result.platform_project_name AS platformProjectName,
       result.platform_project_display_name AS platformProjectDisplayName
     FROM invoice_order_candidates candidate
     INNER JOIN match_results result ON result.id = candidate.match_result_id
     WHERE candidate.request_id = ?
       AND candidate.is_selected = 1
     ORDER BY candidate.id, result.id`,
    [requestId],
  );
  return Array.from(new Set(rows
    .map((row) => formatInvoiceOrderPlatformProject(
      row.platformProjectDisplayName || row.platformProjectName || row.incomeProject,
    ))
    .filter(Boolean)));
}

function assertInvoiceOrderRuleScope(request: OrderRequestRow, fact: LiveOrderFact) {
  if (request.bytedanceRuleIds && (
    fact.sourceType !== RECOGNITION_ORDER_SOURCE || !request.bytedanceRuleIds.includes(Number(fact.ruleId))
  )) {
    throw new InvoiceOrderConflictError("ORDER_NOT_ELIGIBLE", "订单已不属于所选认账规则，请重新核对");
  }
}

// Use the same parent row to serialize whole-order and child reservations.
async function checkOrderFamily(connection: Connection, fact: LiveOrderFact, request: OrderRequestRow) {
  if (fact.sourceType !== RECOGNITION_ORDER_SOURCE) return;
  if (request.invoiceMethod === "gongyi_baobei" && !fact.parentId) {
    const [rows] = await connection.execute<RowDataPacket[]>(
      `SELECT l.main_no, l.child_no FROM invoice_order_candidates c
       JOIN invoice_order_request_inputs i ON i.id = c.request_input_id
       JOIN gongyi_baobei_order_lines l ON l.request_id = c.request_id AND l.child_no = i.input_order_no
       WHERE c.request_id = ? AND c.bill_detail_id = ? AND c.is_eligible = 1`, [request.id, fact.id],
    );
    if (rows.length !== 1 || rows[0].main_no !== rows[0].child_no || fact.operationStatus === "split_replaced") {
      throw new InvoiceOrderConflictError("ORDER_NOT_ELIGIBLE", "订单拆分关系已变化");
    }
  }
  if (!fact.parentId && !fact.splitChildCount) return;
  const table = fact.sourceTable;
  if (table !== "bill_details" && !/^bill_details_archive_\d{6}$/.test(table)) throw new Error("订单来源表异常");
  const parentId = Number(fact.parentId || fact.id);
  const [parents] = await connection.query<RowDataPacket[]>(
    `SELECT p.operation_status, p.bill_no, p.invoice_other_order_no_1, p.invoice_other_order_no_2,
            COALESCE(p.rule_id, f.rule_id) AS rule_id
     FROM ${table} p LEFT JOIN order_files f ON f.id = p.order_file_id WHERE p.id = ? FOR UPDATE`, [parentId],
  );
  const [children] = await connection.query<RowDataPacket[]>(
    `SELECT id, match_result_id FROM ${table} WHERE split_source_detail_id = ? FOR UPDATE`, [parentId],
  );
  if (fact.parentId && request.invoiceMethod === "gongyi_baobei") {
    const parent = parents[0];
    if (parent?.operation_status !== "split_replaced" || !request.bytedanceRuleIds?.includes(Number(parent.rule_id))
      || !children.length || children.some(child => !Number(child.match_result_id))) {
      throw new InvoiceOrderConflictError("ORDER_NOT_ELIGIBLE", "主订单认账状态已变化");
    }
    const [bindings] = await connection.query<RowDataPacket[]>(`SELECT l.main_no, l.child_no, c.raw_data, f.order_no_field
      FROM invoice_order_candidates cand JOIN invoice_order_request_inputs i ON i.id = cand.request_input_id
      JOIN gongyi_baobei_order_lines l ON l.request_id = cand.request_id AND l.child_no = i.input_order_no
      JOIN ${table} c ON c.id = cand.bill_detail_id JOIN detail_split_files f ON f.id = c.detail_split_file_id
      WHERE cand.request_id = ? AND cand.bill_detail_id = ? AND cand.is_eligible = 1`, [request.id, fact.id]);
    const binding = bindings[0];
    const raw = typeof binding?.raw_data === "string" ? JSON.parse(binding.raw_data) : binding?.raw_data;
    const childNo = String(raw?.[binding?.order_no_field] ?? raw?.__normalizedOrderNo ?? "").replace(/\s+/g, "").toUpperCase();
    if (bindings.length !== 1 || ![parent.bill_no, parent.invoice_other_order_no_1, parent.invoice_other_order_no_2].includes(binding.main_no)
      || childNo !== binding.child_no.replace(/\s+/g, "").toUpperCase()) {
      throw new InvoiceOrderConflictError("ORDER_NOT_ELIGIBLE", "主子订单关联已变化");
    }
  }
  const conflicting = fact.parentId ? [parentId] : children.map(child => child.id);
  if (!conflicting.length) return;
  const [claims] = await connection.query<RowDataPacket[]>(
    "SELECT bill_detail_id FROM invoice_order_claims WHERE source_type = 'recognition_order' AND bill_detail_id IN (?) FOR UPDATE",
    [conflicting],
  );
  if (claims.length) throw new InvoiceOrderConflictError("ORDER_ALREADY_CLAIMED", "主订单或拆分明细已被占用或已开票");
}

async function reserveSelections(
  connection: Connection,
  requestId: number,
  selections: InvoiceOrderSelection[],
  actorId: number,
) {
  const request = await selectOrderRequest(connection, requestId, true);
  if (!request || !isInvoiceOrderConfirmationStatus(request.status)) {
    throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "当前订单申请不能确认，请刷新后重试");
  }
  const inputs = await loadInputs(connection, requestId, true);
  const candidates = await loadCandidates(connection, requestId, true);
  let selectedCandidates: CandidateRow[];
  try {
    selectedCandidates = validateInvoiceOrderSelections(selections, inputs, candidates);
  } catch (error) {
    if (error instanceof InvoiceOrderSelectionValidationError) {
      throw new InvoiceOrderConflictError("ORDER_SELECTION_INVALID", error.message);
    }
    throw error;
  }

  const uniqueCandidates = Array.from(new Map(
    selectedCandidates.map((candidate) => [
      invoiceOrderDetailKey(candidate.sourceType, candidate.billDetailId),
      candidate,
    ]),
  ).values());
  const liveFacts = new Map<string, LiveOrderFact>();
  const retentionCutoffDate = getInvoiceOrderRetentionCutoffDate();
  for (const candidate of uniqueCandidates) {
    if (!isInvoiceOrderPartitionRetained(candidate.partitionDate, retentionCutoffDate)) {
      throw new InvoiceOrderConflictError("ORDER_NOT_ELIGIBLE", "订单归属日期已超过最近 24 个月开票范围");
    }
    const fact = await loadLiveOrderFact(
      connection,
      Number(candidate.billDetailId),
      candidate.sourceTable,
      candidate.sourceType,
    );
    if (!fact) {
      throw new InvoiceOrderConflictError("ORDER_NOT_ELIGIBLE", `订单明细 ${candidate.billDetailId} 已不存在`);
    }
    await checkOrderFamily(connection, fact, request);
    assertInvoiceOrderRuleScope(request, fact);
    const eligibility = evaluateInvoiceOrder(fact);
    if (!eligibility.isEligible) {
      throw new InvoiceOrderConflictError(
        "ORDER_NOT_ELIGIBLE",
        eligibility.exclusionMessage || `订单明细 ${candidate.billDetailId} 当前不可开票`,
      );
    }
    if (request.invoiceMethod !== "order" && toCents(candidate.orderAmount) !== eligibility.amountCents) {
      throw new InvoiceOrderConflictError("ORDER_NOT_ELIGIBLE", "订单金额已经变化，请重新核对");
    }
    liveFacts.set(invoiceOrderDetailKey(candidate.sourceType, candidate.billDetailId), fact);
  }

  const claimCondition = sourceDetailCondition(uniqueCandidates);
  const [claimRows] = await connection.query<Array<RowDataPacket & ClaimRow>>(
    `SELECT
       source_type AS sourceType,
       bill_detail_id AS billDetailId,
       request_id AS requestId,
       allocation_id AS allocationId,
       status
     FROM invoice_order_claims
     WHERE ${claimCondition.sql}
     FOR UPDATE`,
    claimCondition.params,
  );
  const conflictingClaim = claimRows.find((claim) => Number(claim.requestId) !== requestId);
  if (conflictingClaim) {
    throw new InvoiceOrderConflictError(
      "ORDER_ALREADY_CLAIMED",
      `订单明细 ${conflictingClaim.billDetailId} 已进入其他开票申请或已经开票`,
    );
  }

  const existingAllocations = await loadAllocations(connection, requestId, true);
  const identifierFieldSnapshots = await loadIdentifierFieldSnapshots(connection, uniqueCandidates);
  let totalCents = 0;
  for (const candidate of uniqueCandidates) {
    const detailId = Number(candidate.billDetailId);
    const detailKey = invoiceOrderDetailKey(candidate.sourceType, detailId);
    const fact = liveFacts.get(detailKey)!;
    const eligibility = evaluateInvoiceOrder(fact);
    const normalizedIdentifierSnapshot = labelInvoiceOrderIdentifiers(
      jsonArray(candidate.identifierSnapshot),
      identifierFieldSnapshots.get(invoiceOrderDetailKey(candidate.sourceType, candidate.orderFileId)),
    );
    totalCents += eligibility.amountCents;
    const existing = existingAllocations.find((allocation) => (
      allocation.sourceType === candidate.sourceType
      && Number(allocation.billDetailId) === detailId
    ));
    let allocationId: number;
    if (existing) {
      if (existing.status !== "released") {
        throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "该申请已经完成订单占用，请刷新后重试");
      }
      await connection.execute(
        `UPDATE invoice_order_allocations
         SET order_file_id = ?, source_table = ?, source_type = ?, partition_date = ?, bill_no = ?, bill_date = ?,
             description = ?, description_field_name = ?, status = 'reserved', reserved_amount = ?, invoiced_amount = 0.00,
             identifier_snapshot = ?, recognition_project_snapshot = ?, release_reason = NULL,
             reserved_at = NOW(), invoiced_at = NULL, released_at = NULL
         WHERE id = ?`,
        [
          fact.orderFileId,
          fact.sourceTable,
          fact.sourceType,
          fact.partitionDate,
          fact.billNo,
          fact.billDate,
          String(fact.description || "").slice(0, 500),
          fact.descriptionFieldName,
          formatCents(eligibility.amountCents),
          JSON.stringify(normalizedIdentifierSnapshot),
          JSON.stringify(jsonArray(candidate.recognitionProjectSnapshot)),
          existing.id,
        ],
      );
      allocationId = Number(existing.id);
    } else {
      const [insertResult] = await connection.execute<ResultSetHeader>(
        `INSERT INTO invoice_order_allocations (
           request_id, bill_detail_id, order_file_id, source_table, source_type, partition_date,
           bill_no, bill_date, description, description_field_name, status, reserved_amount, invoiced_amount,
           identifier_snapshot, recognition_project_snapshot
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'reserved', ?, 0.00, ?, ?)`,
        [
          requestId,
          detailId,
          fact.orderFileId,
          fact.sourceTable,
          fact.sourceType,
          fact.partitionDate,
          fact.billNo,
          fact.billDate,
          String(fact.description || "").slice(0, 500),
          fact.descriptionFieldName,
          formatCents(eligibility.amountCents),
          JSON.stringify(normalizedIdentifierSnapshot),
          JSON.stringify(jsonArray(candidate.recognitionProjectSnapshot)),
        ],
      );
      allocationId = Number(insertResult.insertId);
    }
    try {
      const identifierValues = new Map(normalizedIdentifierSnapshot.flatMap((value) => {
        if (!value || typeof value !== "object") return [];
        const item = value as { type?: unknown; value?: unknown };
        const type = String(item.type || "");
        const identifierValue = cleanOptional(String(item.value || ""));
        return identifierValue ? [[type, identifierValue] as const] : [];
      }));
      await connection.execute(
        `INSERT INTO invoice_order_claims
           (source_type, bill_detail_id, request_id, allocation_id, partition_date,
            order_no, other_order_no_1, other_order_no_2, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'reserved')`,
        [
          fact.sourceType,
          detailId,
          requestId,
          allocationId,
          fact.partitionDate,
          identifierValues.get("order_no") || fact.billNo,
          identifierValues.get("other_order_no_1") || null,
          identifierValues.get("other_order_no_2") || null,
        ],
      );
    } catch (error) {
      if ((error as { code?: string }).code === "ER_DUP_ENTRY") {
        throw new InvoiceOrderConflictError(
          "ORDER_ALREADY_CLAIMED",
          `订单明细 ${detailId} 已进入其他开票申请或已经开票`,
        );
      }
      throw error;
    }
  }

  await connection.execute(
    `UPDATE invoice_order_candidates SET is_selected = 0 WHERE request_id = ?`,
    [requestId],
  );
  for (const candidate of selectedCandidates) {
    await connection.execute(
      `UPDATE invoice_order_candidates
       SET is_selected = 1
       WHERE request_id = ? AND request_input_id = ? AND source_type = ? AND bill_detail_id = ?`,
      [requestId, candidate.requestInputId, candidate.sourceType, candidate.billDetailId],
    );
  }
  const [requestUpdate] = await connection.execute<ResultSetHeader>(
    `UPDATE invoice_requests
     SET requested_amount = ?, amount_mode = 'specified', status = 'pending_review',
         matched_at = NOW(), failure_code = NULL, failure_message = NULL
     WHERE id = ? AND status = ?`,
    [formatCents(totalCents), requestId, request.status],
  );
  if (requestUpdate.affectedRows !== 1) {
    throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "申请状态已变化，请刷新后重试");
  }
  return totalCents;
}

export async function getInvoiceRequestMethod(requestId: number) {
  const connection = await createMysqlConnection();
  try {
    const [rows] = await connection.query<Array<RowDataPacket & { invoiceMethod: "bank_flow" | "order" | "meituan" | "bytedance" | "gongyi_baobei" }>>(
      `SELECT invoice_method AS invoiceMethod FROM invoice_requests WHERE id = ? LIMIT 1`,
      [requestId],
    );
    return rows[0]?.invoiceMethod ?? null;
  } finally {
    await connection.end();
  }
}

export async function insertInvoiceOrderTask(
  connection: Connection, input: CreateInvoiceOrderRequestInput, orderNos: string[],
  method: "order" | "bytedance" | "gongyi_baobei", amount: string, bytedanceRuleIds?: number[],
) {
  const settingsSnapshot = await loadTicketInformationSettingsSnapshot(connection);

  const [insertResult] = await connection.execute<ResultSetHeader>(
    `INSERT INTO invoice_requests (
       request_no, idempotency_key, source, invoice_method, lookup_mode, lookup_method,
       amount_mode, requested_amount, title, tax_no, applicant_id, applicant_name,
       applicant_phone, applicant_email, mailing_address, remarks,
       auto_fill_project_info_snapshot, auto_fill_donation_date_snapshot,
       ticket_code_snapshot, reviewer_mode_snapshot, custom_reviewer_snapshot,
       payee_snapshot, bytedance_rule_ids, status
     ) VALUES (?, ?, ?, ?, 'exact', 'order_numbers', 'specified', ?,
       ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued')`,
    [
      await allocateInvoiceRequestNo(connection),
      input.idempotencyKey,
      method !== "order" ? "platform" : "manual",
      method,
      amount,
      input.title.trim(),
      input.taxNo.trim().toUpperCase(),
      input.applicantId,
      input.applicantName.trim(),
      input.applicantPhone.trim(),
      cleanOptional(input.applicantEmail),
      cleanOptional(input.mailingAddress),
      cleanOptional(input.remarks),
      settingsSnapshot.autoFillProjectInfo,
      settingsSnapshot.autoFillDonationDate,
      settingsSnapshot.ticketCode,
      settingsSnapshot.reviewerMode,
      settingsSnapshot.customReviewer,
      settingsSnapshot.payee,
      bytedanceRuleIds ? JSON.stringify(bytedanceRuleIds) : null,
    ],
  );
  const requestId = Number(insertResult.insertId);
  for (let start = 0; start < orderNos.length; start += 500) {
    const values = orderNos.slice(start, start + 500).map((no, index) => [requestId, no, start + index]);
    await connection.query("INSERT INTO invoice_order_request_inputs (request_id, input_order_no, rank_order) VALUES ?", [values]);
  }
  await connection.execute(
    `INSERT INTO invoice_order_lookup_tasks (request_id, status, available_at)
     VALUES (?, 'queued', NOW())`,
    [requestId],
  );
  await addStatusEvent(
    connection,
    requestId,
    null,
    "queued",
    input.applicantId,
    method === "gongyi_baobei" ? "公益宝贝统计开票，进入订单查找队列" : method === "bytedance" ? "字节统计开票，进入订单查找队列" : "提交订单开票申请，进入查找队列",
  );
  return requestId;
}

export async function createInvoiceOrderRequest(input: CreateInvoiceOrderRequestInput) {
  const orderNos = normalizeInvoiceOrderInputs(input.orderNos);
  if (orderNos.length === 0) {
    throw new InvoiceOrderConflictError("ORDER_NOT_FOUND", "请至少填写一个有效订单号");
  }
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const [existingRows] = await connection.query<Array<RowDataPacket & { id: number }>>(
      `SELECT id FROM invoice_requests WHERE idempotency_key = ? LIMIT 1 FOR UPDATE`,
      [input.idempotencyKey],
    );
    if (existingRows[0]) {
      await connection.commit();
      return getInvoiceOrderRequestDetail(Number(existingRows[0].id));
    }

    const requestId = await insertInvoiceOrderTask(connection, input, orderNos, "order", "0.00");
    const createdInputs = (await loadInputs(connection, requestId)).map(({ id, inputOrderNo, rankOrder }) => ({
      id: Number(id), inputOrderNo, rankOrder: Number(rankOrder),
    }));
    const created = await selectOrderRequest(connection, requestId);
    if (!created) throw new Error("订单开票申请创建后读取失败");
    await connection.commit();
    return {
      ...publicRequest(created),
      orderNos,
      orderInputs: createdInputs,
      recognitionProjectNames: [],
      candidates: [],
      orderAllocations: [],
    };
  } catch (error) {
    await connection.rollback();
    if ((error as { code?: string }).code === "ER_DUP_ENTRY" || error instanceof InvoiceRequestSequenceExhaustedError) {
      const [rows] = await connection.query<Array<RowDataPacket & { id: number }>>(
        `SELECT id FROM invoice_requests WHERE idempotency_key = ? LIMIT 1`,
        [input.idempotencyKey],
      );
      if (rows[0]) return getInvoiceOrderRequestDetail(Number(rows[0].id));
    }
    throw error;
  } finally {
    await connection.end();
  }
}

async function completeOrderMatchFailure(
  connection: Connection,
  taskId: number,
  request: OrderRequestRow,
  failureCode: InvoiceOrderConflictError["code"],
  failureMessage: string,
) {
  await connection.execute(
    `UPDATE invoice_requests
     SET status = 'match_failed', failure_code = ?, failure_message = ?, matched_at = NOW()
     WHERE id = ? AND status IN ('queued', 'matching')`,
    [failureCode, failureMessage.slice(0, 500), request.id],
  );
  await connection.execute(
    `UPDATE invoice_order_lookup_tasks
     SET status = 'succeeded', system_error_count = 0, lease_owner = NULL,
         lease_expires_at = NULL, last_error = ?, finished_at = NOW()
     WHERE id = ?`,
    [failureMessage.slice(0, 1000), taskId],
  );
  await addStatusEvent(
    connection,
    request.id,
    request.status,
    "match_failed",
    null,
    failureMessage,
  );
}

async function lookupConnectionStage(
  taskId: number,
  stage: "claim_lookup" | "fact_lookup" | "finalize",
) {
  const connection = await createMysqlConnection();
  try {
    await connection.execute(
      `UPDATE invoice_order_lookup_tasks SET stage = ? WHERE id = ? AND status = 'running'`,
      [stage, taskId],
    );
  } finally {
    await connection.end();
  }
}

function bytedanceSelectionToken(candidates: CandidateRow[]) {
  const keys = candidates.filter(row => row.isEligible)
    .map(row => JSON.stringify([row.inputOrderNo, row.sourceType, Number(row.billDetailId), row.orderAmount])).sort();
  return createHash("sha256").update(JSON.stringify(keys)).digest("hex");
}

export async function processInvoiceOrderMatchTask(taskId: number, requestId: number, refreshActor?: number) {
  const lookupConnection = await createMysqlConnection();
  let request: OrderRequestRow | null;
  let gongyiLines: Awaited<ReturnType<typeof loadGongyiLines>> = [];
  let orderNos: string[] = [];
  try {
    request = await selectOrderRequest(lookupConnection, requestId);
    if (!request) {
      await lookupConnection.execute(
        `UPDATE invoice_order_lookup_tasks
         SET status = 'failed', lease_owner = NULL, lease_expires_at = NULL,
             last_error = '订单开票申请不存在', finished_at = NOW()
         WHERE id = ?`,
        [taskId],
      );
      return;
    }
    if (refreshActor !== undefined && (request.invoiceMethod === "order" || request.status !== "pending_confirmation" ||
        Number(request.applicantId) !== refreshActor)) {
      throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "只能送审本人待确认的平台开票任务");
    }
    if (refreshActor === undefined && ["pending_confirmation", "pending_review", "invoicing", "invoice_success", "match_failed", "cancelled"]
      .includes(request.status)) {
      await lookupConnection.execute(
        `UPDATE invoice_order_lookup_tasks
         SET status = 'succeeded', lease_owner = NULL, lease_expires_at = NULL, finished_at = NOW()
         WHERE id = ?`,
        [taskId],
      );
      return;
    }
    const inputs = await loadInputs(lookupConnection, requestId);
    if (request.invoiceMethod === "gongyi_baobei") gongyiLines = await loadGongyiLines(lookupConnection, requestId);
    orderNos = inputs.map((item) => item.inputOrderNo);
  } finally {
    await lookupConnection.end();
  }

  const recognitionRuleIds = request.bytedanceRuleIds ?? undefined;
  if (!recognitionRuleIds) await lookupConnectionStage(taskId, "claim_lookup");
  // 限定认账规则的任务直接按查到的明细主键核对全局占用。
  const claimHints = recognitionRuleIds ? [] : Array.from(await lookupInvoiceOrderClaimHints(orderNos));
  await lookupConnectionStage(taskId, "fact_lookup");
  // 批量文件可能超过单次候选查询上限，逐组完成查找再统一核对订单身份。
  const chunkSize = request.invoiceMethod === "bytedance" ? 100 : Math.max(1, orderNos.length);
  type OrderMatch = Awaited<ReturnType<typeof lookupInvoiceOrders>>["matches"][number];
  const lookup: { truncated: boolean; matches: OrderMatch[] } = { truncated: false, matches: [] };
  let gongyi: Awaited<ReturnType<typeof matchGongyiLines>> | undefined;
  if (request.invoiceMethod === "gongyi_baobei") {
    if (!recognitionRuleIds?.length || !gongyiLines.length) throw new Error("公益宝贝任务缺少规则或订单明细");
    const connection = await createMysqlConnection();
    try {
      gongyi = await matchGongyiLines(connection, gongyiLines, recognitionRuleIds);
      lookup.matches.push(...gongyi.matches);
    } finally {
      await connection.end();
    }
  }
  for (let start = 0; !gongyi && start < orderNos.length; start += chunkSize) {
    const part = await lookupInvoiceOrders(orderNos.slice(start, start + chunkSize), recognitionRuleIds);
    lookup.matches.push(...part.matches);
    if (part.truncated) { lookup.truncated = true; break; }
  }
  await lookupConnectionStage(taskId, "finalize");
  await runWithCrossAppDbHeavyLock("invoice-order-match-finalize", async () => {
    const connection = await createMysqlConnection();
    try {
      await connection.beginTransaction();
      const lockedRequest = await selectOrderRequest(connection, requestId, true);
      if (!lockedRequest) {
        await connection.execute(
          `UPDATE invoice_order_lookup_tasks
           SET status = 'failed', lease_owner = NULL, lease_expires_at = NULL,
               last_error = '订单开票申请不存在', finished_at = NOW()
           WHERE id = ?`,
          [taskId],
        );
        await connection.commit();
        return;
      }
      if (refreshActor !== undefined && lockedRequest.status !== "pending_confirmation") {
        throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "任务状态已变更，请刷新");
      }
      if (refreshActor === undefined && ["pending_confirmation", "pending_review", "invoicing", "invoice_success", "match_failed", "cancelled"]
        .includes(lockedRequest.status)) {
        await connection.execute(
          `UPDATE invoice_order_lookup_tasks
           SET status = 'succeeded', lease_owner = NULL, lease_expires_at = NULL, finished_at = NOW()
           WHERE id = ?`,
          [taskId],
        );
        await connection.commit();
        return;
      }

      if (lookup.truncated) {
        if (refreshActor !== undefined) throw new InvoiceOrderConflictError("ORDER_SELECTION_INVALID", "匹配结果过多，请核实捐赠编号");
        await completeOrderMatchFailure(
          connection,
          taskId,
          lockedRequest,
          "ORDER_SELECTION_INVALID",
          "匹配结果过多，请减少本次填写的订单号后重新提交",
        );
        await connection.commit();
        return;
      }
      const allDetailRefs = Array.from(new Map(
        lookup.matches.flatMap((match) => match.orders.map((order) => {
          const ref = { sourceType: order.sourceType, billDetailId: Number(order.id) };
          return [invoiceOrderDetailKey(ref.sourceType, ref.billDetailId), ref] as const;
        })),
      ).values());
      const allDetailKeys = new Set(allDetailRefs.map((ref) => (
        invoiceOrderDetailKey(ref.sourceType, ref.billDetailId)
      )));
      const claimsByDetail = new Map<string, ClaimRow>(claimHints
        .filter(([detailKey]) => allDetailKeys.has(detailKey))
        .map(([detailKey, hint]) => [detailKey, {
          sourceType: hint.sourceType,
          billDetailId: hint.billDetailId,
          requestId: hint.requestId,
          allocationId: 0,
          status: hint.status,
        }]));
      if (allDetailRefs.length > 0) {
        const claimCondition = sourceDetailCondition(allDetailRefs);
        const [claimRows] = await connection.query<Array<RowDataPacket & ClaimRow>>(
          `SELECT
             source_type AS sourceType,
             bill_detail_id AS billDetailId,
             request_id AS requestId,
             allocation_id AS allocationId,
             status
           FROM invoice_order_claims
           WHERE ${claimCondition.sql}
           FOR UPDATE`,
          claimCondition.params,
        );
        const currentClaimIds = new Set(claimRows.map((claim) => (
          invoiceOrderDetailKey(claim.sourceType, claim.billDetailId)
        )));
        for (const detailKey of claimsByDetail.keys()) {
          if (!currentClaimIds.has(detailKey)) claimsByDetail.delete(detailKey);
        }
        for (const claim of claimRows) {
          claimsByDetail.set(invoiceOrderDetailKey(claim.sourceType, claim.billDetailId), claim);
        }
      }

      const evaluatedMatches = lookup.matches.map((match) => ({
        input: match.input,
        orders: match.orders.map((order) => {
          const eligibility = evaluateInvoiceOrder({
            sourceType: order.sourceType,
            partitionDate: String(order.partitionDate).slice(0, 10),
            ruleId: order.ruleId as string | number | null,
            ruleName: String(order.ruleName || ""),
            detailPackageType: String(order.detailPackageType || ""),
            totalAmount: order.totalAmount as string | number | null,
            refundAmount: order.refundAmount as string | number | null,
            matchResultId: order.matchResultId as string | number | null,
            operationStatus: String(order.operationStatus || ""),
            lifecycleStatus: String(order.lifecycleStatus || ""),
            splitChildCount: order.splitChildCount as string | number | null,
            splitRecognizedChildCount: order.splitRecognizedChildCount as string | number | null,
          });
          if (order.hasClaimedChild) Object.assign(eligibility, { isEligible: false, exclusionCode: "ORDER_ALREADY_CLAIMED", exclusionMessage: "拆分子订单已被占用或已开票" });
          const claim = claimsByDetail.get(invoiceOrderDetailKey(order.sourceType, order.id));
          return claim
            ? {
              order,
              eligibility: {
                isEligible: false,
                amountCents: 0,
                exclusionCode: claim.status === "refunded"
                  ? "ORDER_ALREADY_REFUNDED"
                  : claim.status === "invoiced"
                    ? "ORDER_ALREADY_INVOICED"
                    : "ORDER_ALREADY_RESERVED",
                exclusionMessage: claim.status === "refunded"
                  ? "该订单明细已经退款，不能再次开票"
                  : claim.status === "invoiced"
                    ? "该订单明细已经开票"
                    : "该订单明细已进入其他待审开票申请",
              },
            }
            : { order, eligibility };
        }),
      }));
      if (gongyi) {
        const used = new Set<number>();
        const repeated = new Set<number>();
        for (const { orders } of evaluatedMatches) {
          for (const { order } of orders) {
            if (used.has(order.id)) repeated.add(order.id);
            used.add(order.id);
          }
        }
        for (const [index, match] of evaluatedMatches.entries()) {
          const line = gongyiLines[index];
          const reason = gongyi.reasons.get(line.lineNo);
          for (const { order, eligibility } of match.orders) {
            const exclusion = reason ?? (repeated.has(order.id) ? "订单重复" : undefined);
            if (exclusion) Object.assign(eligibility, { isEligible: false, exclusionCode: "GONGYI_ORDER_MISMATCH", exclusionMessage: exclusion });
          }
          if ((reason ?? null) !== line.reason) await connection.execute(
            "UPDATE gongyi_baobei_order_lines SET lookup_reason = ? WHERE request_id = ? AND line_no = ?",
            [reason ?? null, requestId, line.lineNo],
          );
        }
      }
      if (lockedRequest.invoiceMethod === "bytedance") {
        const donations = await loadBytedanceDonations(connection, requestId);
        const amounts = new Map<string, string | null>();
        for (const line of donations) {
          amounts.set(line.donationNo, amounts.has(line.donationNo) ? null : line.amount);
        }
        const seen = new Set<string>();
        const repeated = new Set<string>();
        for (const { orders } of evaluatedMatches) {
          for (const { order } of orders) {
            const key = invoiceOrderDetailKey(order.sourceType, order.id);
            if (seen.has(key)) repeated.add(key);
            seen.add(key);
          }
        }
        for (const { input, orders } of evaluatedMatches) {
          for (const { order, eligibility } of orders) {
            if (!eligibility.isEligible) continue;
            let reason: string | undefined;
            if (orders.length !== 1) reason = "匹配到多条订单明细";
            else if (!amounts.get(input) || repeated.has(invoiceOrderDetailKey(order.sourceType, order.id))) reason = "订单重复";
            else if (amounts.get(input) !== formatCents(eligibility.amountCents)) reason = "金额不一致";
            if (reason) {
              eligibility.isEligible = false;
              eligibility.exclusionCode = "BYTEDANCE_ORDER_MISMATCH";
              eligibility.exclusionMessage = reason;
            }
          }
        }
      }
      const matchDecision = decideInvoiceOrderMatchFinalization(evaluatedMatches);
      const inputs = await loadInputs(connection, requestId, true);
      const inputIds = new Map(inputs.map((item) => [item.inputOrderNo, Number(item.id)]));
      await connection.execute(`DELETE FROM invoice_order_candidates WHERE request_id = ?`, [requestId]);
      for (const match of evaluatedMatches) {
        const requestInputId = inputIds.get(match.input);
        if (!requestInputId) throw new Error(`订单申请输入不存在：${match.input}`);
        for (const { order, eligibility } of match.orders) {
          await connection.execute(
            `INSERT INTO invoice_order_candidates (
               request_id, request_input_id, bill_detail_id, order_file_id, source_table, source_type,
               partition_date, rule_id, rule_name, detail_package_type, bill_no, bill_date,
               description, description_field_name, order_amount, refund_amount, match_result_id, rule_item_id,
               operation_status, lifecycle_status, split_child_count, split_recognized_child_count,
               identifier_snapshot, recognition_project_snapshot, is_eligible,
               exclusion_code, exclusion_message, is_selected
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
            [
              requestId,
              requestInputId,
              Number(order.id),
              Number(order.orderFileId),
              String(order.sourceTable),
              order.sourceType,
              String(order.partitionDate).slice(0, 10),
              Number(order.ruleId || 0) || null,
              String(order.ruleName || ""),
              cleanOptional(String(order.detailPackageType || "")),
              cleanOptional(String(order.billNo || "")),
              String(order.billDate).slice(0, 10),
              String(order.description || "").slice(0, 500),
              order.descriptionFieldName,
              formatCents(toCents(order.totalAmount)),
              formatCents(toCents(order.refundAmount)),
              Number(order.matchResultId || 0) || null,
              Number(order.ruleItemId || 0) || null,
              String(order.operationStatus || "active"),
              String(order.lifecycleStatus || "normal"),
              Number(order.splitChildCount || 0),
              Number(order.splitRecognizedChildCount || 0),
              JSON.stringify(order.identifiers || []),
              JSON.stringify(order.recognitionProjectNames || []),
              eligibility.isEligible ? 1 : 0,
              eligibility.exclusionCode,
              eligibility.exclusionMessage,
            ],
          );
        }
      }

      await connection.execute(
        `UPDATE invoice_requests
         SET status = 'pending_confirmation', failure_code = NULL, failure_message = NULL, matched_at = NOW()
         WHERE id = ? AND status IN ('queued', 'matching')`,
        [requestId],
      );
      const automaticSelections = evaluatedMatches.map((match) => {
        const eligible = match.orders.filter((item) => item.eligibility.isEligible);
        return eligible.length === 1
          ? {
            inputOrderNo: match.input,
            sourceType: eligible[0].order.sourceType,
            billDetailId: Number(eligible[0].order.id),
          }
          : null;
      });
      if (lockedRequest.invoiceMethod === "order" && matchDecision.canAutomaticallyConfirm
        && automaticSelections.every((selection): selection is InvoiceOrderSelection => Boolean(selection))) {
        const totalCents = await reserveSelections(
          connection,
          requestId,
          automaticSelections,
          Number(lockedRequest.applicantId),
        );
        await addStatusEvent(
          connection,
          requestId,
          lockedRequest.status,
          "pending_review",
          null,
          `订单查找完成，自动确认 ${new Set(automaticSelections.map((item) => (
            invoiceOrderDetailKey(item.sourceType, item.billDetailId)
          ))).size} 条明细，合计 ¥${formatCents(totalCents)}`,
        );
      } else if (refreshActor === undefined) {
        await addStatusEvent(
          connection,
          requestId,
          lockedRequest.status,
          "pending_confirmation",
          null,
          "订单查找完成，等待确认候选明细",
        );
      }
      await connection.execute(
        `UPDATE invoice_order_lookup_tasks
         SET status = 'succeeded', system_error_count = 0, lease_owner = NULL,
             lease_expires_at = NULL, last_error = NULL, finished_at = NOW()
         WHERE id = ?`,
        [taskId],
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      await connection.end();
    }
  });
}

export async function getInvoiceOrderRequestDetail(requestId: number) {
  const connection = await createMysqlConnection();
  try {
    const request = await selectOrderRequest(connection, requestId);
    if (!request) return null;
    const [inputs, candidates, allocations] = await Promise.all([
      loadInputs(connection, requestId),
      loadCandidates(connection, requestId),
      loadAllocations(connection, requestId),
    ]);
    const legacyDescriptionFieldNames = await loadLegacyDescriptionFieldNames(
      connection,
      [...candidates, ...allocations],
    );
    const identifierFieldSnapshots = await loadIdentifierFieldSnapshots(
      connection,
      [...candidates, ...allocations],
    );
    const candidatePlatformProjectNames = await loadCandidatePlatformProjectNames(connection, candidates);
    const fundraisingPlatformOptions = await resolveFundraisingPlatformOptions(
      connection,
      candidates
        .filter((candidate) => Boolean(candidate.isSelected))
        .flatMap((candidate) => candidatePlatformProjectNames.get(Number(candidate.id)) || []),
    );
    const snapshotRemarkNames = Array.from(new Set(
      allocations.flatMap((allocation) => jsonArray(allocation.recognitionProjectSnapshot))
        .map((value) => String(value || "").trim())
        .filter(Boolean),
    ));
    const currentRemarkNames = await loadCurrentOrderRemarkNames(connection, requestId);
    const recognitionProjectNames = snapshotRemarkNames.some((value) => value.includes(" / "))
      ? snapshotRemarkNames
      : currentRemarkNames.length > 0
        ? currentRemarkNames
        : snapshotRemarkNames;
    return {
      ...publicRequest(request),
      bytedanceSnapshot: request.invoiceMethod !== "order" ? bytedanceSelectionToken(candidates) : "",
      gongyiLines: request.invoiceMethod === "gongyi_baobei" ? (await loadGongyiLines(connection, requestId)).map(line => ({ billId: line.main, donationNo: line.child, amount: line.amount, lookupReason: line.reason })) : [],
      bytedanceDonations: request.invoiceMethod === "bytedance" ? await loadBytedanceDonations(connection, requestId) : [],
      orderNos: inputs.map((input) => input.inputOrderNo),
      fundraisingPlatformOptions,
      orderInputs: inputs.map((input) => ({
        id: Number(input.id),
        inputOrderNo: input.inputOrderNo,
        rankOrder: Number(input.rankOrder),
      })),
      recognitionProjectNames,
      candidates: candidates.map((candidate) => ({
        id: Number(candidate.id),
        requestInputId: Number(candidate.requestInputId),
        inputOrderNo: candidate.inputOrderNo,
        billDetailId: Number(candidate.billDetailId),
        orderFileId: Number(candidate.orderFileId),
        sourceTable: candidate.sourceTable,
        sourceType: candidate.sourceType,
        partitionDate: String(candidate.partitionDate).slice(0, 10),
        ruleId: candidate.ruleId ? Number(candidate.ruleId) : null,
        ruleName: candidate.ruleName,
        detailPackageType: candidate.detailPackageType,
        billNo: candidate.billNo,
        billDate: String(candidate.billDate).slice(0, 10),
        description: candidate.description,
        descriptionFieldName: displayInvoiceOrderDescriptionFieldName(
          candidate.descriptionFieldName
            || legacyDescriptionFieldNames.get(invoiceOrderDetailKey(
              candidate.sourceType,
              candidate.billDetailId,
            )),
        ),
        orderAmount: Number(candidate.orderAmount || 0),
        refundAmount: Number(candidate.refundAmount || 0),
        identifiers: labelInvoiceOrderIdentifiers(
          jsonArray(candidate.identifierSnapshot),
          identifierFieldSnapshots.get(invoiceOrderDetailKey(candidate.sourceType, candidate.orderFileId)),
        ),
        platformProjectNames: candidatePlatformProjectNames.get(Number(candidate.id)) ?? [],
        recognitionProjectNames: jsonArray(candidate.recognitionProjectSnapshot).map(String),
        splitChildCount: Number(candidate.splitChildCount || 0),
        splitRecognizedChildCount: Number(candidate.splitRecognizedChildCount || 0),
        isEligible: Boolean(candidate.isEligible),
        exclusionCode: candidate.exclusionCode,
        exclusionMessage: candidate.exclusionMessage,
        isSelected: Boolean(candidate.isSelected),
      })),
      orderAllocations: allocations.map((allocation) => ({
        id: Number(allocation.id),
        billDetailId: Number(allocation.billDetailId),
        orderFileId: Number(allocation.orderFileId),
        sourceTable: allocation.sourceTable,
        sourceType: allocation.sourceType,
        partitionDate: String(allocation.partitionDate).slice(0, 10),
        billNo: allocation.billNo,
        billDate: String(allocation.billDate).slice(0, 10),
        description: allocation.description,
        descriptionFieldName: displayInvoiceOrderDescriptionFieldName(
          allocation.descriptionFieldName
            || legacyDescriptionFieldNames.get(invoiceOrderDetailKey(
              allocation.sourceType,
              allocation.billDetailId,
            )),
        ),
        status: allocation.status,
        reservedAmount: Number(allocation.reservedAmount || 0),
        invoicedAmount: Number(allocation.invoicedAmount || 0),
        identifiers: labelInvoiceOrderIdentifiers(
          jsonArray(allocation.identifierSnapshot),
          identifierFieldSnapshots.get(invoiceOrderDetailKey(allocation.sourceType, allocation.orderFileId)),
        ),
        recognitionProjectNames: jsonArray(allocation.recognitionProjectSnapshot).map(String),
        releaseReason: allocation.releaseReason,
      })),
    };
  } finally {
    await connection.end();
  }
}

export async function confirmInvoiceOrderCandidates(
  requestId: number,
  selections: InvoiceOrderSelection[] | { bytedanceSnapshot: string },
  actorId: number,
) {
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const request = await selectOrderRequest(connection, requestId, true);
    if (!request) throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "订单开票申请不存在");
    if (Number(request.applicantId) !== actorId) {
      throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "只能确认本人提交的订单开票申请");
    }
    if (!isInvoiceOrderConfirmationStatus(request.status)) {
      throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "当前订单申请不能确认，请刷新后重试");
    }
    if ((!Array.isArray(selections)) !== (request.invoiceMethod !== "order")) {
      throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "开票方式与送审操作不一致");
    }
    let selected: InvoiceOrderSelection[];
    if (Array.isArray(selections)) {
      selected = selections;
    } else {
      const candidates = await loadCandidates(connection, requestId, true);
      if (request.status !== "pending_confirmation" || bytedanceSelectionToken(candidates) !== selections.bytedanceSnapshot) {
        throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "可开票订单已变化，请核对更新后的明细再送审");
      }
      selected = candidates.filter(row => row.isEligible).map(row => ({
        inputOrderNo: row.inputOrderNo, sourceType: row.sourceType, billDetailId: Number(row.billDetailId),
      }));
    }
    const totalCents = await reserveSelections(connection, requestId, selected, actorId);
    await addStatusEvent(
      connection,
      requestId,
      request.status,
      "pending_review",
      actorId,
      `确认订单明细并预占 ¥${formatCents(totalCents)}`,
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
  return getInvoiceOrderRequestDetail(requestId);
}

export async function refreshBytedanceCandidates(requestId: number, actorId: number) {
  const db = await createMysqlConnection();
  let taskId: number;
  try {
    const [rows] = await db.execute<RowDataPacket[]>(
      "SELECT id FROM invoice_order_lookup_tasks WHERE request_id = ?", [requestId],
    );
    if (!rows.length) throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "找不到订单查找任务");
    taskId = Number(rows[0].id);
  } finally {
    await db.end();
  }
  await processInvoiceOrderMatchTask(taskId, requestId, actorId);
}

export async function retryInvoiceOrderMatch(
  requestId: number,
  actorId: number,
  mode: "retry" | "refreshBytedance" | "restartBytedance" = "retry",
) {
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const request = await selectOrderRequest(connection, requestId, true);
    if (!request) throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "订单开票申请不存在");
    if (Number(request.applicantId) !== actorId) {
      throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "只能重新查找本人提交的订单开票申请");
    }
    const canRetry = mode === "restartBytedance"
      ? request.invoiceMethod === "bytedance" && request.status === "cancelled"
      : request.status === "match_failed" || (
        mode === "refreshBytedance" && request.invoiceMethod !== "order" && request.status === "pending_confirmation"
      );
    if (!canRetry) {
      throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "当前订单申请不需要重新查找");
    }

    const [taskRows] = await connection.query<Array<RowDataPacket & {
      id: number;
      status: "queued" | "running" | "retry_wait" | "succeeded" | "failed";
    }>>(
      `SELECT id, status
       FROM invoice_order_lookup_tasks
       WHERE request_id = ?
       LIMIT 1
       FOR UPDATE`,
      [requestId],
    );
    const task = taskRows[0];
    if (!task) throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "订单查找任务不存在");
    if (task.status === "running") {
      throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "系统正在查找该订单，请稍后重试");
    }

    await connection.execute(`DELETE FROM invoice_order_candidates WHERE request_id = ?`, [requestId]);
    await connection.execute(
      `UPDATE invoice_requests
       SET status = 'queued', failure_code = NULL, failure_message = NULL
       WHERE id = ? AND status = ?`,
      [requestId, request.status],
    );
    await connection.execute(
      `UPDATE invoice_order_lookup_tasks
       SET status = 'queued',
           stage = 'claim_lookup',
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
      requestId,
      request.status,
      "queued",
      actorId,
      mode === "restartBytedance" ? "申请人重启字节统计开票" : "人工重新查找订单",
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}

export async function cancelInvoiceOrderRequest(requestId: number, actorId: number) {
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const request = await selectOrderRequest(connection, requestId, true);
    if (!request) throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "订单开票申请不存在");
    if (Number(request.applicantId) !== actorId) {
      throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "只能取消本人提交的订单开票申请");
    }
    if (request.status === "cancelled") {
      await connection.commit();
      return getInvoiceOrderRequestDetail(requestId);
    }
    if (request.status !== "pending_confirmation") {
      throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "当前订单开票申请不能取消");
    }
    await connection.execute(
      `UPDATE invoice_order_allocations
       SET status = 'released', release_reason = '申请人取消订单开票', released_at = NOW()
       WHERE request_id = ? AND status = 'reserved'`,
      [requestId],
    );
    await connection.execute(
      `DELETE FROM invoice_order_claims WHERE request_id = ? AND status = 'reserved'`,
      [requestId],
    );
    await connection.execute(
      `UPDATE invoice_order_candidates SET is_selected = 0 WHERE request_id = ?`,
      [requestId],
    );
    await connection.execute(
      `UPDATE invoice_requests
       SET status = 'cancelled', failure_code = NULL, failure_message = NULL
       WHERE id = ? AND status = 'pending_confirmation'`,
      [requestId],
    );
    await addStatusEvent(connection, requestId, request.status, "cancelled", actorId, "申请人取消订单开票申请");
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
  return getInvoiceOrderRequestDetail(requestId);
}

export async function rejectInvoiceOrderReview(requestId: number, actorId: number) {
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const request = await selectOrderRequest(connection, requestId, true);
    if (!request || request.status !== "pending_review") {
      throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "当前订单开票申请不能驳回");
    }
    const allocations = await loadAllocations(connection, requestId, true);
    if (!allocations.some((allocation) => allocation.status === "reserved")) {
      throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "订单明细预占已失效");
    }
    await connection.execute(
      `UPDATE invoice_order_allocations
       SET status = 'released', release_reason = '订单开票审核驳回', released_at = NOW()
       WHERE request_id = ? AND status = 'reserved'`,
      [requestId],
    );
    await connection.execute(
      `DELETE FROM invoice_order_claims WHERE request_id = ? AND status = 'reserved'`,
      [requestId],
    );
    await connection.execute(
      `UPDATE invoice_order_candidates SET is_selected = 0 WHERE request_id = ?`,
      [requestId],
    );
    await connection.execute(
      `UPDATE invoice_requests
       SET status = 'pending_confirmation', requested_amount = 0.00,
           failure_code = NULL, failure_message = NULL
       WHERE id = ? AND status = 'pending_review'`,
      [requestId],
    );
    await addStatusEvent(
      connection,
      requestId,
      "pending_review",
      "pending_confirmation",
      actorId,
      "驳回订单开票，释放全部订单明细占用",
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
  return getInvoiceOrderRequestDetail(requestId);
}

export async function markInvoiceOrderIssued(
  requestId: number,
  actorId: number,
  actorAccount: string,
  platformAllocations: InvoicePlatformAllocationInput[] = [],
) {
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const request = await selectOrderRequest(connection, requestId, true);
    if (!request) throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "订单开票申请不存在");
    if (request.status === "invoice_success") {
      await connection.commit();
      return getInvoiceOrderRequestDetail(requestId);
    }
    if (request.status !== "pending_review" && request.status !== "invoicing") {
      throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "当前订单开票申请不能确认开票");
    }
    const allocations = await loadAllocations(connection, requestId, true);
    const reserved = allocations.filter((allocation) => allocation.status === "reserved");
    if (reserved.length === 0) {
      throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "订单明细预占已失效");
    }
    const claimCondition = sourceDetailCondition(reserved);
    const [claims] = await connection.query<Array<RowDataPacket & ClaimRow>>(
      `SELECT
         source_type AS sourceType,
         bill_detail_id AS billDetailId,
         request_id AS requestId,
         allocation_id AS allocationId,
         status
       FROM invoice_order_claims
       WHERE ${claimCondition.sql}
       FOR UPDATE`,
      claimCondition.params,
    );
    if (
      claims.length !== reserved.length
      || claims.some((claim) => Number(claim.requestId) !== requestId || claim.status !== "reserved")
    ) {
      throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "订单明细占用已失效");
    }
    let totalCents = 0;
    const retentionCutoffDate = getInvoiceOrderRetentionCutoffDate();
    for (const allocation of reserved) {
      if (!isInvoiceOrderPartitionRetained(allocation.partitionDate, retentionCutoffDate)) {
        throw new InvoiceOrderConflictError("ORDER_NOT_ELIGIBLE", "订单归属日期已超过最近 24 个月开票范围");
      }
      const fact = await loadLiveOrderFact(
        connection,
        Number(allocation.billDetailId),
        allocation.sourceTable,
        allocation.sourceType,
      );
      if (!fact) {
        throw new InvoiceOrderConflictError("ORDER_NOT_ELIGIBLE", `订单明细 ${allocation.billDetailId} 已不存在`);
      }
      await checkOrderFamily(connection, fact, request);
      assertInvoiceOrderRuleScope(request, fact);
      const eligibility = evaluateInvoiceOrder(fact);
      if (!eligibility.isEligible) {
        throw new InvoiceOrderConflictError(
          "ORDER_NOT_ELIGIBLE",
          eligibility.exclusionMessage || `订单明细 ${allocation.billDetailId} 当前不可开票`,
        );
      }
      if (formatCents(eligibility.amountCents) !== Number(allocation.reservedAmount).toFixed(2)) {
        throw new InvoiceOrderConflictError("ORDER_NOT_ELIGIBLE", "订单金额已经变化，请驳回后重新确认");
      }
      totalCents += eligibility.amountCents;
    }
    const invoiceRemarkNames = await loadCurrentOrderRemarkNames(connection, requestId);
    if (invoiceRemarkNames.length > 0) {
      await connection.execute(
        `UPDATE invoice_order_allocations
         SET recognition_project_snapshot = ?
         WHERE request_id = ? AND status = 'reserved'`,
        [JSON.stringify(invoiceRemarkNames), requestId],
      );
    }
    const candidates = await loadCandidates(connection, requestId);
    const fundraisingPlatformOptions = await loadOrderFundraisingPlatformOptions(connection, candidates);
    let normalizedPlatformAllocations;
    try {
      normalizedPlatformAllocations = normalizeInvoicePlatformAllocations(
        fundraisingPlatformOptions,
        platformAllocations,
        formatCents(totalCents),
      );
    } catch (error) {
      if (error instanceof InvoicePlatformAllocationValidationError) {
        throw new InvoiceOrderConflictError("PLATFORM_ALLOCATION_INVALID", error.message);
      }
      throw error;
    }
    await saveInvoicePlatformAllocations(connection, requestId, normalizedPlatformAllocations);
    await connection.execute(
      `UPDATE invoice_order_allocations
       SET status = 'invoiced', invoiced_amount = reserved_amount, invoiced_at = NOW()
       WHERE request_id = ? AND status = 'reserved'`,
      [requestId],
    );
    await connection.execute(
      `UPDATE invoice_order_claims SET status = 'invoiced' WHERE request_id = ? AND status = 'reserved'`,
      [requestId],
    );
    const invoiceNo = request.invoiceNo || formatSimulatedInvoiceNo();
    await connection.execute(
      `UPDATE invoice_requests
       SET status = 'invoice_success', invoice_amount = ?, invoice_no = ?,
           reviewer_id = ?, reviewer_account = ?, reviewed_at = COALESCE(reviewed_at, NOW()),
           invoiced_at = NOW(), failure_code = NULL, failure_message = NULL
       WHERE id = ?`,
      [formatCents(totalCents), invoiceNo, actorId, actorAccount, requestId],
    );
    await addStatusEvent(
      connection,
      requestId,
      request.status,
      "invoice_success",
      actorId,
      `确认订单开票 ¥${formatCents(totalCents)}`,
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
  return getInvoiceOrderRequestDetail(requestId);
}
