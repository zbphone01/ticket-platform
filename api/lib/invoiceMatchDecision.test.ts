import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_RECOGNITION_ATTEMPTS,
  shouldRequireFlowConfirmation,
  shouldWaitForRecognition,
} from "./invoiceMatchDecision.ts";

test("没有匹配流水时不进入等待认账", () => {
  assert.equal(shouldWaitForRecognition([], 1), false);
});

test("存在未认账的匹配流水时进入等待认账", () => {
  assert.equal(shouldWaitForRecognition([
    { recognitionStatus: "recognized" },
    { recognitionStatus: "unrecognized" },
  ], 1), true);
});

test("匹配流水均已认账时不进入等待认账", () => {
  assert.equal(shouldWaitForRecognition([
    { recognitionStatus: "recognized" },
  ], 1), false);
});

test("达到认账等待重试上限后不再等待", () => {
  assert.equal(shouldWaitForRecognition([
    { recognitionStatus: "unrecognized" },
  ], MAX_RECOGNITION_ATTEMPTS), false);
});

test("精确查找只要匹配到多条原始流水就进入人工确认", () => {
  assert.equal(shouldRequireFlowConfirmation("exact", 3, 1, false), true);
  assert.equal(shouldRequireFlowConfirmation("exact", 3, 2, false), true);
  assert.equal(shouldRequireFlowConfirmation("exact", 1, 1, false), false);
});

test("模糊查找只要匹配到流水就进入人工确认", () => {
  assert.equal(shouldRequireFlowConfirmation("fuzzy", 1, 0, false), true);
  assert.equal(shouldRequireFlowConfirmation("fuzzy", 2, 0, false), true);
  assert.equal(shouldRequireFlowConfirmation("fuzzy", 0, 0, false), false);
});

test("模糊查找已选择流水后不再返回待确认", () => {
  assert.equal(shouldRequireFlowConfirmation("fuzzy", 2, 0, true), false);
});
