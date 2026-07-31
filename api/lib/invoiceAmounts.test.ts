import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateInvoiceAllocationSummary,
  formatCents,
  resolveInvoiceRequestCents,
  toCents,
} from "./invoiceAmounts.ts";

test("金额统一按分计算", () => {
  assert.equal(toCents("0.01"), 1);
  assert.equal(toCents("10.105"), 1011);
  assert.equal(formatCents(1011), "10.11");
});

test("可开票金额扣除待审、开票中和已开票金额", () => {
  const result = calculateInvoiceAllocationSummary("100.00", [
    { status: "reserved", reservedAmount: "20.00", invoicedAmount: "0.00" },
    { status: "invoicing", reservedAmount: "10.00", invoicedAmount: "0.00" },
    { status: "invoiced", reservedAmount: "30.00", invoicedAmount: "25.00" },
    { status: "released", reservedAmount: "99.00", invoicedAmount: "99.00" },
  ]);

  assert.deepEqual(result, {
    flowCents: 10000,
    pendingCents: 3000,
    invoicedCents: 2500,
    availableCents: 4500,
  });
});

test("占用超过流水金额时可开票金额不会为负数", () => {
  const result = calculateInvoiceAllocationSummary("10.00", [
    { status: "invoiced", reservedAmount: "0.00", invoicedAmount: "12.00" },
  ]);
  assert.equal(result.availableCents, 0);
});

test("指定金额模式保留申请金额", () => {
  assert.equal(resolveInvoiceRequestCents("specified", 3000, 5000), 3000);
});

test("流水全额模式使用当前剩余可开票金额", () => {
  assert.equal(resolveInvoiceRequestCents("full_available", 0, 5000), 5000);
  assert.equal(resolveInvoiceRequestCents("full_available", 1000, 3200), 3200);
});
