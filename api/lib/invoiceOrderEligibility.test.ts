import assert from "node:assert/strict";
import test from "node:test";
import { evaluateAlipayInvoiceOrder } from "./invoiceOrderEligibility.ts";

const validOrder = {
  ruleName: "支付宝",
  detailPackageType: "T+1",
  totalAmount: "100.00",
  refundAmount: "0.00",
  matchResultId: 10,
  operationStatus: "active",
  lifecycleStatus: "normal",
};

test("已认账的支付宝 T+1 正数订单可开票", () => {
  assert.deepEqual(evaluateAlipayInvoiceOrder(validOrder), {
    isEligible: true,
    amountCents: 10000,
    exclusionCode: null,
    exclusionMessage: null,
  });
});

test("退款、零金额和未认账订单不可开票", () => {
  assert.equal(evaluateAlipayInvoiceOrder({ ...validOrder, totalAmount: "-20", refundAmount: "20" }).exclusionCode, "ORDER_REFUND");
  assert.equal(evaluateAlipayInvoiceOrder({ ...validOrder, totalAmount: "0" }).exclusionCode, "ORDER_AMOUNT_INVALID");
  assert.equal(evaluateAlipayInvoiceOrder({ ...validOrder, matchResultId: null }).exclusionCode, "ORDER_NOT_RECOGNIZED");
});

test("明细分账订单必须所有子明细完成认账", () => {
  const splitOrder = {
    ...validOrder,
    matchResultId: null,
    operationStatus: "split_replaced",
    splitChildCount: 3,
    splitRecognizedChildCount: 3,
  };
  assert.equal(evaluateAlipayInvoiceOrder(splitOrder).isEligible, true);
  assert.equal(evaluateAlipayInvoiceOrder({ ...splitOrder, splitRecognizedChildCount: 2 }).exclusionCode, "ORDER_NOT_RECOGNIZED");
});

test("非支付宝或非 T+1 订单留给后续适配器", () => {
  assert.equal(evaluateAlipayInvoiceOrder({ ...validOrder, ruleName: "微信" }).exclusionCode, "ORDER_RULE_UNSUPPORTED");
  assert.equal(evaluateAlipayInvoiceOrder({ ...validOrder, detailPackageType: "打包明细" }).exclusionCode, "ORDER_PACKAGE_TYPE_UNSUPPORTED");
});
