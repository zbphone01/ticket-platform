import assert from "node:assert/strict";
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
