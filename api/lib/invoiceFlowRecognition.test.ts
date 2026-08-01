import assert from "node:assert/strict";
import test from "node:test";
import { resolveInvoiceFlowRecognitionSource } from "./invoiceFlowRecognition.ts";

test("到账认账证据优先于同任务中的明细认账上下文", () => {
  assert.equal(resolveInvoiceFlowRecognitionSource({
    hasArrivalRecognition: 1,
    hasDetailRecognition: 1,
  }), "arrival");
});

test("只有明细认账证据时判定为明细认账", () => {
  assert.equal(resolveInvoiceFlowRecognitionSource({
    hasArrivalRecognition: 0,
    hasDetailRecognition: "1",
  }), "detail");
});

test("手动认账或尚未确定认账来源时保持其他类型", () => {
  assert.equal(resolveInvoiceFlowRecognitionSource({
    hasArrivalRecognition: null,
    hasDetailRecognition: false,
  }), "other");
});
