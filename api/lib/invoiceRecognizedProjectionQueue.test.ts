import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { normalizeProjectionPollDelayMs } from "./invoiceRecognizedProjectionScheduler.ts";
import { getRecognizedInvoiceProjectionArchiveTable } from "./invoiceRecognizedProjectionTables.ts";

test("已认账订单窄表按分区日期进入对应月份归档表", () => {
  assert.equal(
    getRecognizedInvoiceProjectionArchiveTable("2026-08-02"),
    "recognized_invoice_orders_archive_202608",
  );
});

test("窄表归档拒绝非标准日期", () => {
  assert.throws(
    () => getRecognizedInvoiceProjectionArchiveTable("2026/08/02"),
    /日期格式异常/,
  );
});

test("投影工作器不再引用旧订单索引表", () => {
  const source = readFileSync(
    new URL("./invoiceRecognizedProjectionQueue.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /invoice_order_index_jobs/);
  assert.doesNotMatch(source, /invoice_order_identifiers/);
  assert.doesNotMatch(source, /setInterval\s*\(/);
  assert.match(source, /getNextPollDelayMs/);
});

test("投影工作器在队列空闲时使用 60 秒兜底", () => {
  assert.equal(normalizeProjectionPollDelayMs(null), 60_000);
  assert.equal(normalizeProjectionPollDelayMs(undefined), 60_000);
});

test("投影工作器按最早可执行时间调度并限制边界", () => {
  assert.equal(normalizeProjectionPollDelayMs(-1), 25);
  assert.equal(normalizeProjectionPollDelayMs(0), 25);
  assert.equal(normalizeProjectionPollDelayMs("1000.1"), 1001);
  assert.equal(normalizeProjectionPollDelayMs(90_000), 60_000);
});
