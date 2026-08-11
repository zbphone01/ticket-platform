import assert from "node:assert/strict";
import test from "node:test";
import {
  isRefundInvoiceClaimTable,
  resolveRefundLookupTarget,
} from "./refundLookupDecision.ts";

test("订单号退款只查已开票占用热表和月归档表", () => {
  assert.equal(isRefundInvoiceClaimTable("invoice_order_claims"), true);
  assert.equal(isRefundInvoiceClaimTable("invoice_order_claims_archive_202608"), true);
  assert.equal(isRefundInvoiceClaimTable("bill_details_archive_202608"), false);
  assert.equal(isRefundInvoiceClaimTable("invoice_order_claims_archive_invalid"), false);
});

test("退款查找只接受唯一开票请求", () => {
  assert.deepEqual(resolveRefundLookupTarget([]), { status: "not_found", requestId: null });
  assert.deepEqual(resolveRefundLookupTarget([12, 12]), { status: "matched", requestId: 12 });
  assert.deepEqual(resolveRefundLookupTarget([12, 13]), { status: "ambiguous", requestId: null });
});
