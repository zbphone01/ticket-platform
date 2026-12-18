import {
  bigint,
  boolean,
  char,
  date,
  datetime,
  decimal,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  serial,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import { sql } from "drizzle-orm";

export const users = mysqlTable("users", {
  id: serial("id").primaryKey(),
  username: varchar("username", { length: 100 }).notNull().unique(),
  passwordHash: varchar("password_hash", { length: 255 }).notNull(),
  name: varchar("name", { length: 100 }),
  role: mysqlEnum("role", ["admin", "operator", "finance"]).default("operator").notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  loginFailedAttempts: int("login_failed_attempts").default(0).notNull(),
  lockedAt: timestamp("locked_at"),
  twoFactorSecret: varchar("two_factor_secret", { length: 512 }),
  twoFactorEnabled: boolean("two_factor_enabled").default(false).notNull(),
  twoFactorEnabledAt: timestamp("two_factor_enabled_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const sessions = mysqlTable("sessions", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number", unsigned: true }).notNull(),
  token: varchar("token", { length: 255 }).notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  tokenIdx: index("sess_token_idx").on(table.token),
  userIdx: index("sess_user_idx").on(table.userId),
}));

export type User = typeof users.$inferSelect;

export const ticketPlatformSettings = mysqlTable("ticket_platform_settings", {
  id: int("id", { unsigned: true }).primaryKey(),
  autoFillProjectInfo: boolean("auto_fill_project_info").default(true).notNull(),
  autoFillDonationDate: boolean("auto_fill_donation_date").default(true).notNull(),
  ticketCode: varchar("ticket_code", { length: 50 }).default("").notNull(),
  reviewerMode: mysqlEnum("reviewer_mode", ["review_account", "custom"])
    .default("review_account")
    .notNull(),
  customReviewer: varchar("custom_reviewer", { length: 100 }).default("").notNull(),
  payee: varchar("payee", { length: 100 }).default("").notNull(),
  updatedBy: bigint("updated_by", { mode: "number", unsigned: true }),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const bankAccounts = mysqlTable("bank_accounts", {
  id: serial("id").primaryKey(),
  bankName: varchar("bank_name", { length: 50 }).notNull(),
  accountNo: varchar("account_no", { length: 100 }).notNull(),
  accountAlias: varchar("account_alias", { length: 200 }).default("").notNull(),
  sourceType: mysqlEnum("source_type", ["upload", "manual"]).default("manual").notNull(),
  isDefault: boolean("is_default").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  bankAccountUniqueIdx: uniqueIndex("ba_bank_account_uq").on(table.bankName, table.accountNo),
}));

export const bankFlows = mysqlTable("bank_flows", {
  id: serial("id").primaryKey(),
  taskId: bigint("task_id", { mode: "number", unsigned: true }).notNull(),
  bankName: varchar("bank_name", { length: 50 }).notNull(),
  bankAccountId: bigint("bank_account_id", { mode: "number", unsigned: true }),
  referenceNo: varchar("reference_no", { length: 100 }).notNull(),
  transactionTime: varchar("transaction_time", { length: 30 }).notNull(),
  income: decimal("income", { precision: 18, scale: 2 }).notNull(),
  counterpartyName: varchar("counterparty_name", { length: 200 }),
  recognitionStatus: mysqlEnum("recognition_status", [
    "unrecognized",
    "partial_matched",
    "recognized",
    "large_variance",
  ]).notNull(),
});

export const invoiceOrderRequestInputs = mysqlTable("invoice_order_request_inputs", {
  id: serial("id").primaryKey(),
  requestId: bigint("request_id", { mode: "number", unsigned: true }).notNull(),
  inputOrderNo: varchar("input_order_no", { length: 100 }).notNull(),
  rankOrder: int("rank_order").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  requestInputUniqueIdx: uniqueIndex("iori_request_input_uq").on(table.requestId, table.inputOrderNo),
  requestRankIdx: index("iori_request_rank_idx").on(table.requestId, table.rankOrder, table.id),
}));

export const invoiceOrderCandidates = mysqlTable("invoice_order_candidates", {
  id: serial("id").primaryKey(),
  requestId: bigint("request_id", { mode: "number", unsigned: true }).notNull(),
  requestInputId: bigint("request_input_id", { mode: "number", unsigned: true }).notNull(),
  billDetailId: bigint("bill_detail_id", { mode: "number", unsigned: true }).notNull(),
  orderFileId: bigint("order_file_id", { mode: "number", unsigned: true }).notNull(),
  sourceTable: varchar("source_table", { length: 64 }).notNull(),
  sourceType: varchar("source_type", { length: 32 }).default("recognition_order").notNull(),
  partitionDate: date("partition_date", { mode: "string" }).notNull(),
  ruleId: bigint("rule_id", { mode: "number", unsigned: true }),
  ruleName: varchar("rule_name", { length: 200 }).notNull(),
  detailPackageType: varchar("detail_package_type", { length: 30 }),
  billNo: varchar("bill_no", { length: 100 }),
  billDate: date("bill_date", { mode: "string" }).notNull(),
  description: varchar("description", { length: 500 }).notNull(),
  descriptionFieldName: varchar("description_field_name", { length: 100 }),
  orderAmount: decimal("order_amount", { precision: 18, scale: 2 }).notNull(),
  refundAmount: decimal("refund_amount", { precision: 18, scale: 2 }).default("0.00").notNull(),
  matchResultId: bigint("match_result_id", { mode: "number", unsigned: true }),
  ruleItemId: bigint("rule_item_id", { mode: "number", unsigned: true }),
  operationStatus: varchar("operation_status", { length: 20 }).notNull(),
  lifecycleStatus: varchar("lifecycle_status", { length: 30 }).notNull(),
  splitChildCount: int("split_child_count").default(0).notNull(),
  splitRecognizedChildCount: int("split_recognized_child_count").default(0).notNull(),
  identifierSnapshot: json("identifier_snapshot").notNull(),
  recognitionProjectSnapshot: json("recognition_project_snapshot").notNull(),
  isEligible: boolean("is_eligible").default(false).notNull(),
  exclusionCode: varchar("exclusion_code", { length: 80 }),
  exclusionMessage: varchar("exclusion_message", { length: 500 }),
  isSelected: boolean("is_selected").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  requestInputDetailUniqueIdx: uniqueIndex("ioc_request_input_detail_uq").on(
    table.requestId,
    table.requestInputId,
    table.sourceType,
    table.billDetailId,
  ),
  requestEligibleIdx: index("ioc_request_eligible_idx").on(
    table.requestId,
    table.isEligible,
    table.requestInputId,
    table.id,
  ),
  detailRequestIdx: index("ioc_detail_request_idx").on(table.sourceType, table.billDetailId, table.requestId),
}));

export const invoiceOrderAllocations = mysqlTable("invoice_order_allocations", {
  id: serial("id").primaryKey(),
  requestId: bigint("request_id", { mode: "number", unsigned: true }).notNull(),
  billDetailId: bigint("bill_detail_id", { mode: "number", unsigned: true }).notNull(),
  orderFileId: bigint("order_file_id", { mode: "number", unsigned: true }).notNull(),
  sourceTable: varchar("source_table", { length: 64 }).notNull(),
  sourceType: varchar("source_type", { length: 32 }).default("recognition_order").notNull(),
  partitionDate: date("partition_date", { mode: "string" }).notNull(),
  billNo: varchar("bill_no", { length: 100 }),
  billDate: date("bill_date", { mode: "string" }).notNull(),
  description: varchar("description", { length: 500 }).notNull(),
  descriptionFieldName: varchar("description_field_name", { length: 100 }),
  status: mysqlEnum("status", ["reserved", "invoiced", "released"]).default("reserved").notNull(),
  reservedAmount: decimal("reserved_amount", { precision: 18, scale: 2 }).notNull(),
  invoicedAmount: decimal("invoiced_amount", { precision: 18, scale: 2 }).default("0.00").notNull(),
  identifierSnapshot: json("identifier_snapshot").notNull(),
  recognitionProjectSnapshot: json("recognition_project_snapshot").notNull(),
  releaseReason: varchar("release_reason", { length: 500 }),
  reservedAt: timestamp("reserved_at").defaultNow().notNull(),
  invoicedAt: timestamp("invoiced_at"),
  releasedAt: timestamp("released_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  requestDetailUniqueIdx: uniqueIndex("ioa_request_detail_uq").on(table.requestId, table.sourceType, table.billDetailId),
  detailStatusIdx: index("ioa_detail_status_idx").on(table.sourceType, table.billDetailId, table.status, table.id),
  requestStatusIdx: index("ioa_request_status_idx").on(table.requestId, table.status, table.id),
}));

export const invoiceOrderClaims = mysqlTable("invoice_order_claims", {
  sourceType: varchar("source_type", { length: 32 }).default("recognition_order").notNull(),
  billDetailId: bigint("bill_detail_id", { mode: "number", unsigned: true }).notNull(),
  requestId: bigint("request_id", { mode: "number", unsigned: true }).notNull(),
  allocationId: bigint("allocation_id", { mode: "number", unsigned: true }).notNull(),
  partitionDate: date("partition_date", { mode: "string" }).notNull(),
  orderNo: varchar("order_no", { length: 100 }),
  otherOrderNo1: varchar("other_order_no_1", { length: 100 }),
  otherOrderNo2: varchar("other_order_no_2", { length: 100 }),
  status: mysqlEnum("status", ["reserved", "invoiced", "refunded"]).default("reserved").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  pk: primaryKey({ columns: [table.sourceType, table.billDetailId], name: "iocla_pk" }),
  allocationUniqueIdx: uniqueIndex("iocla_allocation_uq").on(table.allocationId),
  requestStatusIdx: index("iocla_request_status_idx").on(table.requestId, table.status, table.sourceType, table.billDetailId),
}));

export const invoiceRequestDailySequences = mysqlTable("invoice_request_daily_sequences", {
  requestDate: char("request_date", { length: 8 }).primaryKey(),
  lastSequence: int("last_sequence", { unsigned: true }).notNull(),
});

export const invoiceRequests = mysqlTable("invoice_requests", {
  id: serial("id").primaryKey(),
  requestNo: varchar("request_no", { length: 40 }).notNull(),
  idempotencyKey: varchar("idempotency_key", { length: 64 }).notNull(),
  source: mysqlEnum("source", ["manual", "platform"]).default("manual").notNull(),
  invoiceMethod: mysqlEnum("invoice_method", ["bank_flow", "order", "meituan", "bytedance", "gongyi_baobei"]).default("bank_flow").notNull(),
  bytedanceRuleIds: json("bytedance_rule_ids").$type<number[]>(),
  lookupMode: mysqlEnum("lookup_mode", ["exact", "fuzzy"]).default("exact").notNull(),
  lookupMethod: mysqlEnum("lookup_method", [
    "account_name_date",
    "bank_reference",
    "account_name_month_keyword",
    "order_numbers",
    "meituan_file",
  ]).notNull(),
  arrivalDate: date("arrival_date", { mode: "string" }),
  arrivalMonth: varchar("arrival_month", { length: 7 }),
  accountName: varchar("account_name", { length: 200 }),
  bankName: varchar("bank_name", { length: 50 }),
  referenceNo: varchar("reference_no", { length: 100 }),
  amountMode: mysqlEnum("amount_mode", ["specified", "full_available", "unspecified"]).default("specified").notNull(),
  requestedAmount: decimal("requested_amount", { precision: 18, scale: 2 }).notNull(),
  invoiceAmount: decimal("invoice_amount", { precision: 18, scale: 2 }).default("0.00").notNull(),
  invoiceNo: varchar("invoice_no", { length: 20 }),
  title: varchar("title", { length: 200 }),
  taxNo: varchar("tax_no", { length: 18 }),
  applicantId: bigint("applicant_id", { mode: "number", unsigned: true }).notNull(),
  applicantName: varchar("applicant_name", { length: 100 }).notNull(),
  applicantPhone: varchar("applicant_phone", { length: 20 }),
  applicantEmail: varchar("applicant_email", { length: 255 }),
  mailingAddress: varchar("mailing_address", { length: 500 }),
  remarks: varchar("remarks", { length: 1000 }),
  autoFillProjectInfoSnapshot: boolean("auto_fill_project_info_snapshot").default(true).notNull(),
  autoFillDonationDateSnapshot: boolean("auto_fill_donation_date_snapshot").default(true).notNull(),
  ticketCodeSnapshot: varchar("ticket_code_snapshot", { length: 50 }),
  reviewerModeSnapshot: mysqlEnum("reviewer_mode_snapshot", ["review_account", "custom"]),
  customReviewerSnapshot: varchar("custom_reviewer_snapshot", { length: 100 }),
  payeeSnapshot: varchar("payee_snapshot", { length: 100 }),
  reviewerId: bigint("reviewer_id", { mode: "number", unsigned: true }),
  reviewerAccount: varchar("reviewer_account", { length: 100 }),
  selectedBankFlowId: bigint("selected_bank_flow_id", { mode: "number", unsigned: true }),
  status: mysqlEnum("status", [
    "queued",
    "matching",
    "waiting_recognition",
    "pending_confirmation",
    "pending_review",
    "invoicing",
    "invoice_success",
    "match_failed",
    "cancelled",
    "cannot_invoice",
  ]).default("queued").notNull(),
  failureCode: varchar("failure_code", { length: 80 }),
  failureMessage: varchar("failure_message", { length: 500 }),
  submittedAt: timestamp("submitted_at").defaultNow().notNull(),
  matchedAt: timestamp("matched_at"),
  reviewedAt: timestamp("reviewed_at"),
  invoicedAt: timestamp("invoiced_at"),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  requestNoUniqueIdx: uniqueIndex("ir_request_no_uq").on(table.requestNo),
  idempotencyKeyUniqueIdx: uniqueIndex("ir_idempotency_key_uq").on(table.idempotencyKey),
  statusSubmittedIdx: index("ir_status_submitted_idx").on(table.status, table.submittedAt, table.id),
  applicantSubmittedIdx: index("ir_applicant_submitted_idx").on(table.applicantId, table.submittedAt, table.id),
  selectedFlowIdx: index("ir_selected_flow_idx").on(table.selectedBankFlowId, table.status),
}));

export const invoicePaymentVouchers = mysqlTable("invoice_payment_vouchers", {
  id: serial("id").primaryKey(),
  requestId: bigint("request_id", { mode: "number", unsigned: true }).notNull(),
  contentSha256: char("content_sha256", { length: 64 }).notNull(),
  storageKey: varchar("storage_key", { length: 200 }).notNull(),
  mimeType: varchar("mime_type", { length: 50 }).default("image/webp").notNull(),
  sizeBytes: int("size_bytes", { unsigned: true }).notNull(),
  pixelWidth: int("pixel_width", { unsigned: true }).notNull(),
  pixelHeight: int("pixel_height", { unsigned: true }).notNull(),
  uploaderId: bigint("uploader_id", { mode: "number", unsigned: true }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  requestUniqueIdx: uniqueIndex("ipv_request_uq").on(table.requestId),
}));

export const invoiceRefundTasks = mysqlTable("invoice_refund_tasks", {
  id: serial("id").primaryKey(),
  idempotencyKey: varchar("idempotency_key", { length: 64 }).notNull(),
  inputOrderNos: json("input_order_nos").notNull(),
  inputCount: int("input_count", { unsigned: true }).notNull(),
  lookupResults: json("lookup_results"),
  applicantId: bigint("applicant_id", { mode: "number", unsigned: true }).notNull(),
  applicantAccount: varchar("applicant_account", { length: 100 }).notNull(),
  status: mysqlEnum("status", [
    "queued",
    "pending_review",
    "no_refund_needed",
    "completed",
    "match_failed",
  ])
    .default("queued")
    .notNull(),
  failureCode: varchar("failure_code", { length: 80 }),
  failureMessage: varchar("failure_message", { length: 500 }),
  lastOperatorAccount: varchar("last_operator_account", { length: 100 }).notNull(),
  lastOperatedAt: timestamp("last_operated_at").defaultNow().notNull(),
  queueStatus: mysqlEnum("queue_status", ["queued", "running", "retry_wait", "succeeded", "failed"])
    .default("queued")
    .notNull(),
  attemptCount: int("attempt_count").default(0).notNull(),
  systemErrorCount: int("system_error_count").default(0).notNull(),
  availableAt: datetime("available_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  leaseOwner: varchar("lease_owner", { length: 100 }),
  leaseExpiresAt: datetime("lease_expires_at"),
  lastError: varchar("last_error", { length: 1000 }),
  queueStartedAt: datetime("queue_started_at"),
  queueFinishedAt: datetime("queue_finished_at"),
  submittedAt: timestamp("submitted_at").defaultNow().notNull(),
  lookupCompletedAt: timestamp("lookup_completed_at"),
  confirmedAt: timestamp("confirmed_at"),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  idempotencyUniqueIdx: uniqueIndex("irft_idempotency_uq").on(table.idempotencyKey),
  statusSubmittedIdx: index("irft_status_submitted_idx").on(table.status, table.submittedAt, table.id),
  applicantSubmittedIdx: index("irft_applicant_submitted_idx").on(table.applicantId, table.submittedAt, table.id),
  queueAvailableIdx: index("irft_queue_available_idx").on(table.queueStatus, table.availableAt, table.id),
  leaseIdx: index("irft_lease_idx").on(table.queueStatus, table.leaseExpiresAt),
}));

export const invoiceRefundResults = mysqlTable("invoice_refund_results", {
  id: serial("id").primaryKey(),
  taskId: bigint("task_id", { mode: "number", unsigned: true }).notNull(),
  invoiceRequestId: bigint("invoice_request_id", { mode: "number", unsigned: true }).notNull(),
  invoiceNo: varchar("invoice_no", { length: 20 }).notNull(),
  invoiceAmount: decimal("invoice_amount", { precision: 18, scale: 2 }).notNull(),
  refundedOrderCount: int("refunded_order_count", { unsigned: true }).notNull(),
  refundedAmount: decimal("refunded_amount", { precision: 18, scale: 2 }).notNull(),
  releasedOrderCount: int("released_order_count", { unsigned: true }).notNull(),
  releasedAmount: decimal("released_amount", { precision: 18, scale: 2 }).notNull(),
  status: mysqlEnum("status", ["pending_review", "red_flushed", "rejected"]).default("pending_review").notNull(),
  reviewerId: bigint("reviewer_id", { mode: "number", unsigned: true }),
  reviewerAccount: varchar("reviewer_account", { length: 100 }),
  reviewedAt: timestamp("reviewed_at"),
  redFlushedAt: timestamp("red_flushed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  invoiceRequestIdx: index("irfr_invoice_request_idx").on(table.invoiceRequestId, table.status, table.id),
  taskStatusIdx: index("irfr_task_status_idx").on(table.taskId, table.status, table.id),
  redFlushedAtIdx: index("irfr_red_flushed_at_idx").on(table.status, table.redFlushedAt),
}));

export const invoiceRefundOrders = mysqlTable("invoice_refund_orders", {
  id: serial("id").primaryKey(),
  resultId: bigint("result_id", { mode: "number", unsigned: true }).notNull(),
  originalAllocationId: bigint("original_allocation_id", { mode: "number", unsigned: true }).notNull(),
  sourceType: varchar("source_type", { length: 32 }).notNull(),
  billDetailId: bigint("bill_detail_id", { mode: "number", unsigned: true }).notNull(),
  partitionDate: date("partition_date", { mode: "string" }).notNull(),
  matchedInputOrderNos: json("matched_input_order_nos").notNull(),
  orderNo: varchar("order_no", { length: 100 }),
  otherOrderNo1: varchar("other_order_no_1", { length: 100 }),
  otherOrderNo2: varchar("other_order_no_2", { length: 100 }),
  refundedAmount: decimal("refunded_amount", { precision: 18, scale: 2 }).notNull(),
  identifierSnapshot: json("identifier_snapshot").notNull(),
  recognitionProjectSnapshot: json("recognition_project_snapshot").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  identityIdx: index("irfo_identity_idx").on(table.sourceType, table.billDetailId, table.id),
  allocationIdx: index("irfo_allocation_idx").on(table.originalAllocationId, table.id),
  resultIdx: index("irfo_result_idx").on(table.resultId, table.id),
}));

export const invoiceRefundTaskOperations = mysqlTable("invoice_refund_task_operations", {
  id: serial("id").primaryKey(),
  operationKey: varchar("operation_key", { length: 80 }).notNull(),
  taskId: bigint("task_id", { mode: "number", unsigned: true }).notNull(),
  resultId: bigint("result_id", { mode: "number", unsigned: true }),
  action: mysqlEnum("action", ["submitted", "confirmed", "matched", "approved", "rejected"]).notNull(),
  actorId: bigint("actor_id", { mode: "number", unsigned: true }),
  actorAccount: varchar("actor_account", { length: 100 }).notNull(),
  details: json("details"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  operationKeyUniqueIdx: uniqueIndex("irto_operation_key_uq").on(table.operationKey),
  taskCreatedIdx: index("irto_task_created_idx").on(table.taskId, table.createdAt, table.id),
  resultCreatedIdx: index("irto_result_created_idx").on(table.resultId, table.createdAt, table.id),
}));

export const invoiceMatchTasks = mysqlTable("invoice_match_tasks", {
  id: serial("id").primaryKey(),
  requestId: bigint("request_id", { mode: "number", unsigned: true }).notNull(),
  status: mysqlEnum("status", ["queued", "running", "retry_wait", "succeeded", "failed"]).default("queued").notNull(),
  attemptCount: int("attempt_count").default(0).notNull(),
  systemErrorCount: int("system_error_count").default(0).notNull(),
  availableAt: datetime("available_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  leaseOwner: varchar("lease_owner", { length: 100 }),
  leaseExpiresAt: datetime("lease_expires_at"),
  lastError: varchar("last_error", { length: 1000 }),
  startedAt: datetime("started_at"),
  finishedAt: datetime("finished_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  requestUniqueIdx: uniqueIndex("imt_request_uq").on(table.requestId),
  statusAvailableIdx: index("imt_status_available_idx").on(table.status, table.availableAt, table.id),
  leaseIdx: index("imt_lease_idx").on(table.status, table.leaseExpiresAt),
}));

// 订单事实扫描使用独立持久化队列，避免与流水查找任务互相阻塞。
export const invoiceOrderLookupTasks = mysqlTable("invoice_order_lookup_tasks", {
  id: serial("id").primaryKey(),
  requestId: bigint("request_id", { mode: "number", unsigned: true }).notNull(),
  status: mysqlEnum("status", ["queued", "running", "retry_wait", "succeeded", "failed"]).default("queued").notNull(),
  stage: mysqlEnum("stage", ["claim_lookup", "fact_lookup", "finalize"]).default("claim_lookup").notNull(),
  attemptCount: int("attempt_count").default(0).notNull(),
  systemErrorCount: int("system_error_count").default(0).notNull(),
  availableAt: datetime("available_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  leaseOwner: varchar("lease_owner", { length: 100 }),
  leaseExpiresAt: datetime("lease_expires_at"),
  lastError: varchar("last_error", { length: 1000 }),
  startedAt: datetime("started_at"),
  finishedAt: datetime("finished_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  requestUniqueIdx: uniqueIndex("iolt_request_uq").on(table.requestId),
  statusAvailableIdx: index("iolt_status_available_idx").on(table.status, table.availableAt, table.id),
  leaseIdx: index("iolt_lease_idx").on(table.status, table.leaseExpiresAt),
}));

export const invoiceFlowCandidates = mysqlTable("invoice_flow_candidates", {
  id: serial("id").primaryKey(),
  requestId: bigint("request_id", { mode: "number", unsigned: true }).notNull(),
  bankFlowId: bigint("bank_flow_id", { mode: "number", unsigned: true }).notNull(),
  rankOrder: int("rank_order").default(0).notNull(),
  bankName: varchar("bank_name", { length: 50 }).notNull(),
  referenceNo: varchar("reference_no", { length: 100 }).notNull(),
  transactionTime: varchar("transaction_time", { length: 30 }).notNull(),
  counterpartyName: varchar("counterparty_name", { length: 200 }),
  flowAmount: decimal("flow_amount", { precision: 18, scale: 2 }).notNull(),
  pendingAmount: decimal("pending_amount", { precision: 18, scale: 2 }).default("0.00").notNull(),
  invoicedAmount: decimal("invoiced_amount", { precision: 18, scale: 2 }).default("0.00").notNull(),
  availableAmount: decimal("available_amount", { precision: 18, scale: 2 }).default("0.00").notNull(),
  isEligible: boolean("is_eligible").default(false).notNull(),
  exclusionCode: varchar("exclusion_code", { length: 80 }),
  exclusionMessage: varchar("exclusion_message", { length: 500 }),
  isSelected: boolean("is_selected").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  requestFlowUniqueIdx: uniqueIndex("ifc_request_flow_uq").on(table.requestId, table.bankFlowId),
  requestEligibleIdx: index("ifc_request_eligible_idx").on(table.requestId, table.isEligible, table.rankOrder, table.id),
  flowIdx: index("ifc_flow_idx").on(table.bankFlowId, table.requestId),
}));

export const invoiceFlowAllocations = mysqlTable("invoice_flow_allocations", {
  id: serial("id").primaryKey(),
  requestId: bigint("request_id", { mode: "number", unsigned: true }).notNull(),
  bankFlowId: bigint("bank_flow_id", { mode: "number", unsigned: true }).notNull(),
  status: mysqlEnum("status", ["reserved", "invoicing", "invoiced", "released"]).default("reserved").notNull(),
  reservedAmount: decimal("reserved_amount", { precision: 18, scale: 2 }).default("0.00").notNull(),
  invoicedAmount: decimal("invoiced_amount", { precision: 18, scale: 2 }).default("0.00").notNull(),
  releaseReason: varchar("release_reason", { length: 500 }),
  reservedAt: timestamp("reserved_at").defaultNow().notNull(),
  invoicedAt: timestamp("invoiced_at"),
  releasedAt: timestamp("released_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  requestUniqueIdx: uniqueIndex("ifa_request_uq").on(table.requestId),
  flowStatusIdx: index("ifa_flow_status_idx").on(table.bankFlowId, table.status, table.id),
}));

export const invoicePlatformAllocations = mysqlTable("invoice_platform_allocations", {
  id: serial("id").primaryKey(),
  requestId: bigint("request_id", { mode: "number", unsigned: true }).notNull(),
  platformId: varchar("platform_id", { length: 20 }).notNull(),
  platformNameSnapshot: varchar("platform_name_snapshot", { length: 200 }).notNull(),
  invoicedAmount: decimal("invoiced_amount", { precision: 18, scale: 2 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  requestPlatformUniqueIdx: uniqueIndex("ipa_request_platform_uq").on(table.requestId, table.platformId),
  platformRequestIdx: index("ipa_platform_request_idx").on(table.platformId, table.requestId),
}));

export const invoiceStatusEvents = mysqlTable("invoice_status_events", {
  id: serial("id").primaryKey(),
  requestId: bigint("request_id", { mode: "number", unsigned: true }).notNull(),
  fromStatus: varchar("from_status", { length: 40 }),
  toStatus: varchar("to_status", { length: 40 }).notNull(),
  actorId: bigint("actor_id", { mode: "number", unsigned: true }),
  reason: varchar("reason", { length: 500 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  requestCreatedIdx: index("ise_request_created_idx").on(table.requestId, table.createdAt, table.id),
}));

export type MeituanInvoiceLine = {
  shares?: { storeId: string; amount: string }[];
  availableShares?: { storeId: string; amount: string }[];
  availableAmount?: string;
  submittedShares?: { storeId: string; amount: string }[];
  reason?: string;
  excluded?: boolean;
  invoiceId: string;
  storeIds: string[];
  donor: string;
  amount: string;
  taxNo: string;
  project: string;
};

export const meituanLookupTasks = mysqlTable("meituan_lookup_tasks", {
  requestId: bigint("request_id", { mode: "number", unsigned: true }).primaryKey().references(() => invoiceRequests.id),
  attempts: int("attempts", { unsigned: true }).default(0).notNull(),
});

export const meituanIssuedInvoices = mysqlTable("meituan_issued_invoices", {
  invoiceId: varchar("invoice_id", { length: 255 }).primaryKey(),
  invoiceRequestId: bigint("invoice_request_id", { mode: "number", unsigned: true }).notNull().references(() => invoiceRequests.id),
  invoiceAmount: decimal("invoice_amount", { precision: 18, scale: 2 }).notNull(),
  status: mysqlEnum("status", ["invoiced", "pending_review"]).default("invoiced").notNull(),
  invoicedAt: timestamp("invoiced_at"),
});

export const gongyiBaobeiOrderLines = mysqlTable("gongyi_baobei_order_lines", {
  requestId: bigint("request_id", { mode: "number", unsigned: true }).notNull(),
  lineNo: int("line_no", { unsigned: true }).notNull(),
  mainNo: varchar("main_no", { length: 100 }).notNull(),
  childNo: varchar("child_no", { length: 100 }).notNull(),
  amount: decimal("amount", { precision: 18, scale: 2 }).notNull(),
  lookupReason: varchar("lookup_reason", { length: 200 }),
}, table => [primaryKey({ columns: [table.requestId, table.lineNo] }), uniqueIndex("uq_gongyi_line_child").on(table.requestId, table.childNo)]);

export const bytedanceInvoiceBillDetails = mysqlTable("bytedance_invoice_bill_details", {
  billId: varchar("bill_id", { length: 128 }).primaryKey(),
  requestId: bigint("request_id", { mode: "number", unsigned: true }),
  taxNo: varchar("tax_no", { length: 18 }).notNull(),
  donations: json("donations").$type<{ donationNo: string; amount: string }[]>().notNull(),
}, table => [index("idx_bytedance_bill_request").on(table.requestId)]);

export const bytedanceInvoiceUploads = mysqlTable("bytedance_invoice_uploads", {
  id: serial("id").primaryKey(),
  billId: varchar("bill_id", { length: 128 }).notNull().unique(),
  merchantName: varchar("merchant_name", { length: 255 }).notNull(),
  uploadedAt: timestamp("uploaded_at").defaultNow().notNull(),
  uploadedBy: bigint("uploaded_by", { mode: "number", unsigned: true }).notNull(),
  requestKey: char("request_key", { length: 36 }).notNull(),
  declaredCount: int("declared_count", { unsigned: true }).notNull(),
  declaredAmount: decimal("declared_amount", { precision: 18, scale: 2 }).notNull(),
  actualCount: int("actual_count", { unsigned: true }).notNull(),
  actualAmount: decimal("actual_amount", { precision: 18, scale: 2 }).notNull(),
}, table => [index("idx_bytedance_upload_time").on(table.uploadedAt, table.id)]);

export const meituanInvoiceUploads = mysqlTable("meituan_invoice_uploads", {
  id: serial("id").primaryKey(),
  invoiceYear: int("invoice_year", { unsigned: true }),
  details: json("details").$type<MeituanInvoiceLine[]>(),
  invoiceRequestId: bigint("invoice_request_id", { mode: "number", unsigned: true }).unique("miu_request_unique").references(() => invoiceRequests.id),
  requestKey: char("request_key", { length: 36 }).notNull().unique(),
  uploadedAt: timestamp("uploaded_at").defaultNow().notNull(),
  invoiceCount: int("invoice_count", { unsigned: true }).notNull(),
  invoiceAmount: decimal("invoice_amount", { precision: 18, scale: 2 }).notNull(),
  donationCount: int("donation_count", { unsigned: true }).notNull(),
  donationAmount: decimal("donation_amount", { precision: 18, scale: 2 }).notNull(),
});
