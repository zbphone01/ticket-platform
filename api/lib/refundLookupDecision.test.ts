import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyRefundLookupCandidates,
  collectAvailableRefundMatches,
  isRefundInvoiceClaimTable,
  planRefundClaimActions,
  refundTaskStatusAfterDecisions,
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

test("所有可用订单候选直接按明细去重并保留全部命中输入", () => {
  const detail1 = { key: "recognition_order:1", existingRefundResultId: null, invoiceRequestId: 11 };
  const detail2 = { key: "recognition_order:2", existingRefundResultId: null, invoiceRequestId: 12 };
  const blocked = { key: "recognition_order:3", existingRefundResultId: 99, invoiceRequestId: 13 };
  assert.deepEqual(collectAvailableRefundMatches([
    { inputOrderNo: "A", candidates: [detail1, detail2] },
    { inputOrderNo: "B", candidates: [detail1, blocked] },
    { inputOrderNo: "C", candidates: [] },
  ]), [
    { candidate: detail1, inputOrderNos: ["A", "B"] },
    { candidate: detail2, inputOrderNos: ["A"] },
  ]);
});

test("退款任务在最后一张票据处理后统一进入已完成", () => {
  assert.equal(refundTaskStatusAfterDecisions(2), "pending_review");
  assert.equal(refundTaskStatusAfterDecisions(0), "completed");
});
