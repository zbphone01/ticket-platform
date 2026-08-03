import {
  bigint,
  boolean,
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

export const bankFlows = mysqlTable("bank_flows", {
  id: serial("id").primaryKey(),
  taskId: bigint("task_id", { mode: "number", unsigned: true }).notNull(),
  bankName: varchar("bank_name", { length: 50 }).notNull(),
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

// 认账系统上传完成后写入的文件级任务。票据系统按小批次消费，避免在上传链路逐行同步。
export const invoiceOrderIndexJobs = mysqlTable("invoice_order_index_jobs", {
  id: serial("id").primaryKey(),
  orderFileId: bigint("order_file_id", { mode: "number", unsigned: true }).notNull(),
  ruleId: bigint("rule_id", { mode: "number", unsigned: true }),
  fieldSnapshot: json("field_snapshot").notNull(),
  status: mysqlEnum("status", ["queued", "running", "retry_wait", "succeeded", "failed"]).default("queued").notNull(),
  cursorPartitionDate: date("cursor_partition_date", { mode: "string" }),
  cursorDetailId: bigint("cursor_detail_id", { mode: "number", unsigned: true }).default(0).notNull(),
  indexedDetailCount: bigint("indexed_detail_count", { mode: "number", unsigned: true }).default(0).notNull(),
  indexedIdentifierCount: bigint("indexed_identifier_count", { mode: "number", unsigned: true }).default(0).notNull(),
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
  orderFileUniqueIdx: uniqueIndex("ioij_order_file_uq").on(table.orderFileId),
  statusAvailableIdx: index("ioij_status_available_idx").on(table.status, table.availableAt, table.id),
  leaseIdx: index("ioij_lease_idx").on(table.status, table.leaseExpiresAt),
}));

// 只保存可用于开票检索的非空单号和冷热明细定位，不复制订单事实字段。
export const invoiceOrderIdentifiers = mysqlTable("invoice_order_identifiers", {
  id: serial("id").primaryKey(),
  orderFileId: bigint("order_file_id", { mode: "number", unsigned: true }).notNull(),
  billDetailId: bigint("bill_detail_id", { mode: "number", unsigned: true }).notNull(),
  partitionDate: date("partition_date", { mode: "string" }).notNull(),
  billDate: date("bill_date", { mode: "string" }).notNull(),
  ruleId: bigint("rule_id", { mode: "number", unsigned: true }),
  identifierType: mysqlEnum("identifier_type", [
    "primary_order",
    "financial_flow",
    "business_flow",
    "merchant_order",
  ]).notNull(),
  identifierValue: varchar("identifier_value", { length: 100 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  detailTypeUniqueIdx: uniqueIndex("ioi_detail_type_uq").on(table.billDetailId, table.identifierType),
  valueIdx: index("ioi_value_idx").on(table.identifierValue, table.id),
  orderFileIdx: index("ioi_order_file_idx").on(table.orderFileId, table.id),
}));

// 票据侧已认账订单窄表：一条原始订单一行，不为四类单号建立二级索引。
export const recognizedInvoiceOrders = mysqlTable("recognized_invoice_orders", {
  partitionDate: date("partition_date", { mode: "string" }).notNull(),
  billDetailId: bigint("bill_detail_id", { mode: "number", unsigned: true }).notNull(),
  orderFileId: bigint("order_file_id", { mode: "number", unsigned: true }).notNull(),
  primaryOrderNo: varchar("primary_order_no", { length: 100 }),
  financialFlowNo: varchar("financial_flow_no", { length: 100 }),
  businessFlowNo: varchar("business_flow_no", { length: 100 }),
  merchantOrderNo: varchar("merchant_order_no", { length: 100 }),
  sourceGeneration: bigint("source_generation", { mode: "number", unsigned: true }).notNull(),
}, (table) => ({
  pk: primaryKey({
    columns: [table.partitionDate, table.billDetailId],
    name: "rio_pk",
  }),
  orderFileIdx: index("rio_order_file_idx").on(table.orderFileId),
}));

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
  partitionDate: date("partition_date", { mode: "string" }).notNull(),
  ruleId: bigint("rule_id", { mode: "number", unsigned: true }),
  ruleName: varchar("rule_name", { length: 200 }).notNull(),
  detailPackageType: varchar("detail_package_type", { length: 30 }),
  billNo: varchar("bill_no", { length: 100 }),
  billDate: date("bill_date", { mode: "string" }).notNull(),
  description: varchar("description", { length: 500 }).notNull(),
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
    table.billDetailId,
  ),
  requestEligibleIdx: index("ioc_request_eligible_idx").on(
    table.requestId,
    table.isEligible,
    table.requestInputId,
    table.id,
  ),
  detailRequestIdx: index("ioc_detail_request_idx").on(table.billDetailId, table.requestId),
}));

export const invoiceOrderAllocations = mysqlTable("invoice_order_allocations", {
  id: serial("id").primaryKey(),
  requestId: bigint("request_id", { mode: "number", unsigned: true }).notNull(),
  billDetailId: bigint("bill_detail_id", { mode: "number", unsigned: true }).notNull(),
  orderFileId: bigint("order_file_id", { mode: "number", unsigned: true }).notNull(),
  sourceTable: varchar("source_table", { length: 64 }).notNull(),
  partitionDate: date("partition_date", { mode: "string" }).notNull(),
  billNo: varchar("bill_no", { length: 100 }),
  billDate: date("bill_date", { mode: "string" }).notNull(),
  description: varchar("description", { length: 500 }).notNull(),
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
  requestDetailUniqueIdx: uniqueIndex("ioa_request_detail_uq").on(table.requestId, table.billDetailId),
  detailStatusIdx: index("ioa_detail_status_idx").on(table.billDetailId, table.status, table.id),
  requestStatusIdx: index("ioa_request_status_idx").on(table.requestId, table.status, table.id),
}));

export const invoiceOrderClaims = mysqlTable("invoice_order_claims", {
  billDetailId: bigint("bill_detail_id", { mode: "number", unsigned: true }).primaryKey(),
  requestId: bigint("request_id", { mode: "number", unsigned: true }).notNull(),
  allocationId: bigint("allocation_id", { mode: "number", unsigned: true }).notNull(),
  status: mysqlEnum("status", ["reserved", "invoiced"]).default("reserved").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  allocationUniqueIdx: uniqueIndex("iocla_allocation_uq").on(table.allocationId),
  requestStatusIdx: index("iocla_request_status_idx").on(table.requestId, table.status, table.billDetailId),
}));

export const invoiceRequests = mysqlTable("invoice_requests", {
  id: serial("id").primaryKey(),
  requestNo: varchar("request_no", { length: 40 }).notNull(),
  idempotencyKey: varchar("idempotency_key", { length: 64 }).notNull(),
  source: mysqlEnum("source", ["manual"]).default("manual").notNull(),
  invoiceMethod: mysqlEnum("invoice_method", ["bank_flow", "order"]).default("bank_flow").notNull(),
  lookupMode: mysqlEnum("lookup_mode", ["exact", "fuzzy"]).default("exact").notNull(),
  lookupMethod: mysqlEnum("lookup_method", [
    "account_name_date",
    "bank_reference",
    "account_name_month_keyword",
    "order_numbers",
  ]).notNull(),
  arrivalDate: date("arrival_date", { mode: "string" }),
  arrivalMonth: varchar("arrival_month", { length: 7 }),
  accountName: varchar("account_name", { length: 200 }),
  bankName: varchar("bank_name", { length: 50 }),
  referenceNo: varchar("reference_no", { length: 100 }),
  amountMode: mysqlEnum("amount_mode", ["specified", "full_available", "unspecified"]).default("specified").notNull(),
  requestedAmount: decimal("requested_amount", { precision: 18, scale: 2 }).notNull(),
  invoiceAmount: decimal("invoice_amount", { precision: 18, scale: 2 }).default("0.00").notNull(),
  title: varchar("title", { length: 200 }),
  taxNo: varchar("tax_no", { length: 18 }),
  applicantId: bigint("applicant_id", { mode: "number", unsigned: true }).notNull(),
  applicantName: varchar("applicant_name", { length: 100 }).notNull(),
  applicantPhone: varchar("applicant_phone", { length: 20 }),
  applicantEmail: varchar("applicant_email", { length: 255 }),
  mailingAddress: varchar("mailing_address", { length: 500 }),
  remarks: varchar("remarks", { length: 1000 }),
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
