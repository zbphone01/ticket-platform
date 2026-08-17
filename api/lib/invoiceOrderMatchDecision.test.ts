import assert from "node:assert/strict";
import test from "node:test";
import {
  decideInvoiceOrderMatchFinalization,
  isInvoiceOrderConfirmationStatus,
} from "./invoiceOrderMatchDecision.ts";

function order(isEligible: boolean) {
  return { eligibility: { isEligible } };
}

test("全部订单唯一匹配且可开票时可以自动确认", () => {
  const decision = decideInvoiceOrderMatchFinalization([
    { input: "ORDER-A", orders: [order(true)] },
    { input: "ORDER-B", orders: [order(true)] },
  ]);

  assert.deepEqual(decision, {
    missingInputs: [],
    canAutomaticallyConfirm: true,
  });
});

test("部分订单未找到时保留缺失输入且禁止自动确认", () => {
  const decision = decideInvoiceOrderMatchFinalization([
    { input: "ORDER-A", orders: [order(true)] },
    { input: "ORDER-B", orders: [] },
  ]);

  assert.deepEqual(decision, {
    missingInputs: ["ORDER-B"],
    canAutomaticallyConfirm: false,
  });
});

test("全部订单未找到时不能自动确认", () => {
  const decision = decideInvoiceOrderMatchFinalization([
    { input: "ORDER-A", orders: [] },
    { input: "ORDER-B", orders: [] },
  ]);

  assert.deepEqual(decision, {
    missingInputs: ["ORDER-A", "ORDER-B"],
    canAutomaticallyConfirm: false,
  });
});

test("存在歧义或不可用候选时不自动确认", () => {
  assert.equal(decideInvoiceOrderMatchFinalization([
    { input: "ORDER-A", orders: [order(true), order(true)] },
  ]).canAutomaticallyConfirm, false);
  assert.equal(decideInvoiceOrderMatchFinalization([
    { input: "ORDER-A", orders: [order(false)] },
  ]).canAutomaticallyConfirm, false);
});

test("待确认和匹配失败订单请求都允许提交候选", () => {
  assert.equal(isInvoiceOrderConfirmationStatus("pending_confirmation"), true);
  assert.equal(isInvoiceOrderConfirmationStatus("match_failed"), true);
  assert.equal(isInvoiceOrderConfirmationStatus("queued"), false);
  assert.equal(isInvoiceOrderConfirmationStatus("pending_review"), false);
});
