import assert from "node:assert/strict";
import test from "node:test";
import { evaluateAlipayInvoiceOrder } from "./invoiceOrderEligibility.ts";

const validOrder = {
  partitionDate: "2026-08-05",
  ruleName: "支付宝",
  detailPackageType: "T+1",
  totalAmount: "100.00",
  refundAmount: "0.00",
  matchResultId: 10,
  operationStatus: "active",
  lifecycleStatus: "normal",
};
const evaluationNow = new Date("2026-08-06T04:00:00.000Z");
const evaluate = (fact: Parameters<typeof evaluateAlipayInvoiceOrder>[0]) => (
  evaluateAlipayInvoiceOrder(fact, { now: evaluationNow })
);

test("已认账的支付宝 T+1 正数订单可开票", () => {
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

test("非支付宝或非 T+1 订单留给后续适配器", () => {
  assert.equal(evaluate({ ...validOrder, ruleName: "微信" }).exclusionCode, "ORDER_RULE_UNSUPPORTED");
  assert.equal(evaluate({ ...validOrder, detailPackageType: "打包明细" }).exclusionCode, "ORDER_PACKAGE_TYPE_UNSUPPORTED");
});

test("订单开票只允许归属日期在两年内", () => {
  const now = new Date("2026-08-06T04:00:00.000Z");
  assert.equal(evaluateAlipayInvoiceOrder({
    ...validOrder,
    partitionDate: "2024-08-06",
  }, { now }).isEligible, true);
  assert.equal(evaluateAlipayInvoiceOrder({
    ...validOrder,
    partitionDate: "2024-08-05",
  }, { now }).exclusionCode, "ORDER_RETENTION_EXPIRED");
});
