import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyRefundLookupCandidates,
  isRefundInvoiceClaimTable,
  planRefundClaimActions,
} from "./refundLookupDecision.ts";

test("订单号退款只查已开票占用热表和月归档表", () => {
  assert.equal(isRefundInvoiceClaimTable("invoice_order_claims"), true);
  assert.equal(isRefundInvoiceClaimTable("invoice_order_claims_archive_202608"), true);
  assert.equal(isRefundInvoiceClaimTable("bill_details_archive_202608"), false);
  assert.equal(isRefundInvoiceClaimTable("invoice_order_claims_archive_invalid"), false);
});

test("整票红冲只保留实际退款订单占用并释放其余订单", () => {
  assert.deepEqual(
    planRefundClaimActions(["recognition_order:1", "recognition_order:2"], ["recognition_order:2"]),
    [
      { key: "recognition_order:1", action: "released" },
      { key: "recognition_order:2", action: "refunded" },
    ],
  );
  assert.throws(() => planRefundClaimActions(["recognition_order:1"], []), /没有实际退款订单/);
  assert.throws(
    () => planRefundClaimActions(["recognition_order:1"], ["recognition_order:2"]),
    /不属于原票据/,
  );
});

test("批量退款按每个输入订单号区分唯一、多候选和不可用", () => {
  assert.equal(classifyRefundLookupCandidates(0, 0), "not_found");
  assert.equal(classifyRefundLookupCandidates(1, 0), "unavailable");
  assert.equal(classifyRefundLookupCandidates(1, 1), "matched");
  assert.equal(classifyRefundLookupCandidates(2, 2), "ambiguous");
});
