import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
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
});
