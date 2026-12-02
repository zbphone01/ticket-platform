import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync("db/migrations/migrate-v0.1.23-invoice-only-order-source.sql", "utf8");
const runner = readFileSync("scripts/migrate-v0.1.23.mjs", "utf8");
const schema = readFileSync("db/schema.ts", "utf8");

test("来源迁移覆盖候选、分配、热占用和占用归档", () => {
  assert.match(migration, /ALTER TABLE `invoice_order_candidates`/);
  assert.match(migration, /ALTER TABLE `invoice_order_allocations`/);
  assert.ok(migration.includes("REGEXP '^invoice_order_claims_archive_[0-9]{6}$'"));
  assert.match(migration, /ADD PRIMARY KEY \(`source_type`, `bill_detail_id`\)/);
  assert.match(migration, /`request_id`, `request_input_id`, `source_type`, `bill_detail_id`/);
  assert.match(migration, /`request_id`, `source_type`, `bill_detail_id`/);
  const addTemporaryIndexAt = migration.indexOf("ADD KEY `iocla_request_status_v0123_tmp`");
  const dropOldIndexAt = migration.indexOf("DROP INDEX `iocla_request_status_idx`");
  const renameTemporaryIndexAt = migration.indexOf(
    "RENAME INDEX `iocla_request_status_v0123_tmp` TO `iocla_request_status_idx`",
  );
  assert.ok(addTemporaryIndexAt >= 0);
  assert.ok(dropOldIndexAt > addTemporaryIndexAt);
  assert.ok(renameTemporaryIndexAt > dropOldIndexAt);
});

test("迁移执行器区分前置、完成和混合结构", () => {
  assert.match(runner, /function classifyState/);
  assert.match(runner, /"needs-migration"/);
  assert.match(runner, /"current"/);
  assert.match(runner, /"recoverable"/);
  assert.match(runner, /repairRecoverableClaimIndexes/);
  assert.match(runner, /iocla_request_status_v0123_tmp/);
  assert.match(runner, /数据库处于新旧混合或非预期状态/);
  assert.match(runner, /必须先完成认账平台 v10\.72 三表迁移/);
  assert.match(runner, /runningInvoiceOnlyUploads/);
  assert.match(runner, /DELIMITER 前存在未结束 SQL/);
});

test("应用模型的联合身份与迁移索引一致", () => {
  assert.match(schema, /primaryKey\(\{ columns: \[table\.sourceType, table\.billDetailId\]/);
  assert.match(schema, /requestInputDetailUniqueIdx: uniqueIndex\("ioc_request_input_detail_uq"\)/);
  assert.match(
    schema,
    /table\.requestId,\s*table\.requestInputId,\s*table\.sourceType,\s*table\.billDetailId/,
  );
  assert.match(schema, /requestDetailUniqueIdx: uniqueIndex\("ioa_request_detail_uq"\)/);
  assert.match(schema, /table\.requestId, table\.sourceType, table\.billDetailId/);
});
