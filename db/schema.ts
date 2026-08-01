import {
  bigint,
  boolean,
  date,
  datetime,
  decimal,
  index,
  int,
  mysqlEnum,
  mysqlTable,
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
