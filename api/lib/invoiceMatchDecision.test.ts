import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_RECOGNITION_ATTEMPTS,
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
