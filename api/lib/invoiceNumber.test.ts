import assert from "node:assert/strict";
import test from "node:test";
import { formatSimulatedInvoiceNo } from "./invoiceNumber.ts";

test("模拟票据号码使用上海日期和时间", () => {
  assert.equal(formatSimulatedInvoiceNo(new Date("2026-08-10T15:59:59.000Z")), "20260810235959");
});
