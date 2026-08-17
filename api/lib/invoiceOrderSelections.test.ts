import assert from "node:assert/strict";
import test from "node:test";
import {
  InvoiceOrderSelectionValidationError,
  validateInvoiceOrderSelections,
} from "./invoiceOrderSelections.ts";

const inputs = [
  { id: 1, inputOrderNo: "ORDER-A" },
  { id: 2, inputOrderNo: "ORDER-B" },
];
const candidates = [
  { requestInputId: 1, sourceType: "recognition_order" as const, billDetailId: 11, isEligible: 1 },
  { requestInputId: 1, sourceType: "invoice_only" as const, billDetailId: 11, isEligible: 1 },
  { requestInputId: 1, sourceType: "recognition_order" as const, billDetailId: 13, isEligible: 0 },
  { requestInputId: 2, sourceType: "recognition_order" as const, billDetailId: 21, isEligible: 1 },
];

test("每个输入订单号可以确认多条候选明细", () => {
  const selected = validateInvoiceOrderSelections([
    { inputOrderNo: "ORDER-A", sourceType: "recognition_order", billDetailId: 11 },
    { inputOrderNo: "ORDER-A", sourceType: "invoice_only", billDetailId: 11 },
    { inputOrderNo: "ORDER-B", sourceType: "recognition_order", billDetailId: 21 },
  ], inputs, candidates);

  assert.deepEqual(selected.map((candidate) => candidate.sourceType), [
    "recognition_order",
    "invoice_only",
    "recognition_order",
  ]);
});

test("重复的同一候选选择只保留一次", () => {
  const selected = validateInvoiceOrderSelections([
    { inputOrderNo: " ORDER-A ", sourceType: "recognition_order", billDetailId: 11 },
    { inputOrderNo: "ORDER-A", sourceType: "recognition_order", billDetailId: 11 },
    { inputOrderNo: "ORDER-B", sourceType: "recognition_order", billDetailId: 21 },
  ], inputs, candidates);

  assert.deepEqual(selected.map((candidate) => candidate.billDetailId), [11, 21]);
});

test("每个存在可开票候选的输入订单号仍须至少确认一条明细", () => {
  assert.throws(
    () => validateInvoiceOrderSelections([
      { inputOrderNo: "ORDER-A", sourceType: "recognition_order", billDetailId: 11 },
    ], inputs, candidates),
    (error) => error instanceof InvoiceOrderSelectionValidationError
      && error.message === "每个存在可开票明细的订单号都必须至少确认一条明细",
  );
});

test("只有已开票候选的输入订单号可以跳过", () => {
  const selected = validateInvoiceOrderSelections([
    { inputOrderNo: "ORDER-A", sourceType: "recognition_order", billDetailId: 11 },
  ], inputs, [
    ...candidates.filter((candidate) => candidate.requestInputId === 1),
    { requestInputId: 2, sourceType: "recognition_order" as const, billDetailId: 21, isEligible: 0 },
  ]);
  assert.deepEqual(selected.map((candidate) => candidate.billDetailId), [11]);
});

test("完全没有候选的匹配失败输入可以跳过", () => {
  const selected = validateInvoiceOrderSelections([
    { inputOrderNo: "ORDER-A", sourceType: "recognition_order", billDetailId: 11 },
  ], inputs, candidates.filter((candidate) => candidate.requestInputId === 1));

  assert.deepEqual(selected.map((candidate) => candidate.billDetailId), [11]);
});

test("不可用或不属于对应输入的候选不能确认", () => {
  assert.throws(
    () => validateInvoiceOrderSelections([
      { inputOrderNo: "ORDER-A", sourceType: "recognition_order", billDetailId: 13 },
      { inputOrderNo: "ORDER-B", sourceType: "recognition_order", billDetailId: 21 },
    ], inputs, candidates),
    /订单号 ORDER-A 的候选明细不可用/,
  );
  assert.throws(
    () => validateInvoiceOrderSelections([
      { inputOrderNo: "ORDER-A", sourceType: "recognition_order", billDetailId: 21 },
      { inputOrderNo: "ORDER-B", sourceType: "recognition_order", billDetailId: 21 },
    ], inputs, candidates),
    /订单号 ORDER-A 的候选明细不可用/,
  );
});
