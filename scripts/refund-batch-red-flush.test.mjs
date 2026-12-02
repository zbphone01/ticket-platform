import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const schema = fs.readFileSync("db/schema.ts", "utf8");
const migration = fs.readFileSync("db/migrations/migrate-v0.1.26-refund-batch-red-flush.sql", "utf8");
const service = fs.readFileSync("api/lib/refundService.ts", "utf8");
const migrationRunner = fs.readFileSync("scripts/migrate-v0.1.26.mjs", "utf8");
const reviewMigration = fs.readFileSync("db/migrations/migrate-v0.1.27-refund-review-workflow.sql", "utf8");
const reviewMigrationRunner = fs.readFileSync("scripts/migrate-v0.1.27.mjs", "utf8");
const recordsPage = fs.readFileSync("src/pages/RefundRecordsPage.tsx", "utf8");
const requestPage = fs.readFileSync("src/pages/NewRefundRequestPage.tsx", "utf8");
const reviewPage = fs.readFileSync("src/pages/RefundReviewPage.tsx", "utf8");

test("批量退款只使用四张退款表并把队列字段合并到任务表", () => {
  for (const table of [
    "invoice_refund_tasks",
    "invoice_refund_results",
    "invoice_refund_orders",
    "invoice_refund_task_operations",
  ]) {
    assert.match(schema, new RegExp(table));
    assert.equal(migration.includes(`CREATE TABLE \`${table}\``), true);
  }
  assert.match(schema, /queueStatus: mysqlEnum\("queue_status"/);
  assert.doesNotMatch(schema, /mysqlTable\("invoice_refund_lookup_tasks"/);
  assert.match(migration, /DROP TABLE IF EXISTS `invoice_refund_lookup_tasks`/);
});

test("退款订单保留 refunded 占用而未退款订单删除占用", () => {
  assert.match(schema, /\["reserved", "invoiced", "refunded"\]/);
  assert.match(migration, /enum\(''reserved'',''invoiced'',''refunded''\)/);
  assert.match(service, /SET status = 'refunded'/);
  assert.match(service, /DELETE FROM \$\{claim\.tableName\}/);
  assert.match(service, /invoice_order_allocations WHERE request_id = \? AND status = 'invoiced'/);
});

test("退款结果锁定原票据且退款订单只保存实际退款明细", () => {
  assert.match(migration, /UNIQUE KEY `irfr_invoice_request_uq` \(`invoice_request_id`\)/);
  assert.match(migration, /UNIQUE KEY `irfo_identity_uq` \(`source_type`, `bill_detail_id`\)/);
  assert.match(service, /INSERT INTO invoice_refund_orders/);
  assert.doesNotMatch(migration, /released_order_ids|released_orders|invoice_refund_released/);
});

test("非空旧退款表只能在显式确认丢弃数据后迁移", () => {
  assert.match(migrationRunner, /--discard-legacy-data/);
  assert.match(migrationRunner, /oldRefundRowCount !== 0 && !options\.discardLegacyData/);
  assert.match(migrationRunner, /已显式确认不备份并丢弃/);
});

test("退款审核增量迁移增加真实任务与结果状态并释放驳回历史唯一约束", () => {
  assert.match(reviewMigration, /'no_refund_needed','completed'/);
  assert.match(reviewMigration, /'pending_review','red_flushed','rejected'/);
  assert.match(reviewMigration, /DROP INDEX `irfr_invoice_request_uq`/);
  assert.match(reviewMigration, /ADD INDEX `irfr_invoice_request_idx`/);
  assert.match(reviewMigration, /'submitted','confirmed','matched','approved','rejected'/);
  assert.match(reviewMigrationRunner, /pendingConfirmationCount/);
  assert.match(reviewMigrationRunner, /activeQueueCount/);
  assert.ok(reviewMigration.indexOf("ADD INDEX `irfr_invoice_request_idx`") < reviewMigration.indexOf("DROP INDEX `irfr_invoice_request_uq`"));
  assert.ok(reviewMigration.indexOf("ADD INDEX `irfo_allocation_idx`") < reviewMigration.indexOf("DROP INDEX `irfo_allocation_uq`"));
});

test("退款查找直接生成待审票据且驳回不修改订单占用", () => {
  assert.match(service, /createRefundResultsFromMatches/);
  assert.match(service, /status IN \('pending_review', 'red_flushed'\)/);
  assert.match(service, /SET status = 'rejected'/);
  const rejectFunction = service.slice(service.indexOf("export async function rejectRefundResult"));
  assert.doesNotMatch(rejectFunction, /SET status = 'refunded'/);
  assert.doesNotMatch(rejectFunction, /DELETE FROM \$\{claim\.tableName\}/);
});

test("退款前端缓存排队任务、三行显示订单号并提供逐票驳回", () => {
  assert.match(requestPage, /utils\.refund\.list\.setData/);
  assert.match(requestPage, /dialogState === "submitting"/);
  assert.match(recordsPage, /task\.orderNos\.slice\(0, 3\)/);
  assert.match(recordsPage, /matchedInputCount/);
  assert.match(recordsPage, />…<\/button>/);
  assert.doesNotMatch(recordsPage, /task\.failureMessage/);
  assert.match(reviewPage, /trpc\.refund\.reject\.useMutation/);
  assert.match(reviewPage, /确认驳回该票据/);
});
