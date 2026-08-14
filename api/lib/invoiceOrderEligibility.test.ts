import assert from "node:assert/strict";
import test from "node:test";
import { evaluateInvoiceOrder } from "./invoiceOrderEligibility.ts";

const validOrder = {
  partitionDate: "2026-08-05",
  ruleId: 27,
  ruleName: "支付宝",
  detailPackageType: "T+1",
  totalAmount: "100.00",
  refundAmount: "0.00",
  matchResultId: 10,
  operationStatus: "active",
  lifecycleStatus: "normal",
};
const evaluationNow = new Date("2026-08-06T04:00:00.000Z");
const evaluate = (fact: Parameters<typeof evaluateInvoiceOrder>[0]) => (
  evaluateInvoiceOrder(fact, { now: evaluationNow })
);

test("已认账的正数订单可开票", () => {
  assert.deepEqual(evaluate(validOrder), {
    isEligible: true,
    amountCents: 10000,
    exclusionCode: null,
    exclusionMessage: null,
  });
});

test("退款、零金额和未认账订单不可开票", () => {
  assert.equal(evaluate({ ...validOrder, totalAmount: "-20", refundAmount: "20" }).exclusionCode, "ORDER_REFUND");
  assert.equal(evaluate({ ...validOrder, totalAmount: "0" }).exclusionCode, "ORDER_AMOUNT_INVALID");
  assert.equal(evaluate({ ...validOrder, matchResultId: null }).exclusionCode, "ORDER_NOT_RECOGNIZED");
});

test("不认账明细无需到账认账即可开票，但仍校验日期和正数金额", () => {
  assert.equal(evaluate({
    ...validOrder,
    sourceType: "invoice_only",
    matchResultId: null,
  }).isEligible, true);
  assert.equal(evaluate({
    ...validOrder,
    sourceType: "invoice_only",
    matchResultId: null,
    totalAmount: "0",
  }).exclusionCode, "ORDER_AMOUNT_INVALID");
  assert.equal(evaluate({
    ...validOrder,
    sourceType: "invoice_only",
    matchResultId: null,
    partitionDate: "2024-07-31",
  }).exclusionCode, "ORDER_RETENTION_EXPIRED");
});

test("明细分账订单必须所有子明细完成认账", () => {
  const splitOrder = {
    ...validOrder,
    matchResultId: null,
    operationStatus: "split_replaced",
    splitChildCount: 3,
    splitRecognizedChildCount: 3,
  };
  assert.equal(evaluate(splitOrder).isEligible, true);
  assert.equal(evaluate({ ...splitOrder, splitRecognizedChildCount: 2 }).exclusionCode, "ORDER_NOT_RECOGNIZED");
});

test("所有规则和明细包类型均使用统一订单开票资格", () => {
  assert.equal(evaluate({
    ...validOrder,
    ruleId: 24,
    ruleName: "财付通其他规则",
  }).isEligible, true);
  assert.equal(evaluate({
    ...validOrder,
    ruleId: 999,
    ruleName: "其他支付渠道",
    detailPackageType: "打包明细",
  }).isEligible, true);
});

test("尚未确定归属日期的打包明细不可开票", () => {
  assert.equal(evaluate({
    ...validOrder,
    detailPackageType: "打包明细",
    lifecycleStatus: "unmatched_package",
  }).exclusionCode, "ORDER_NOT_READY");
});

test("订单开票只允许归属日期在当月月初回溯 24 个月内", () => {
  const now = new Date("2026-08-06T04:00:00.000Z");
  assert.equal(evaluateInvoiceOrder({
    ...validOrder,
    partitionDate: "2024-08-06",
  }, { now }).isEligible, true);
  assert.equal(evaluateInvoiceOrder({
    ...validOrder,
    partitionDate: "2024-07-31",
  }, { now }).exclusionCode, "ORDER_RETENTION_EXPIRED");
});
