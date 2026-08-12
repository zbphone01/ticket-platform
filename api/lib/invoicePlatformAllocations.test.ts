import assert from "node:assert/strict";
import test from "node:test";
import {
  extractPlatformProjectCode,
  InvoicePlatformAllocationValidationError,
  normalizeInvoicePlatformAllocations,
} from "./invoicePlatformAllocations.ts";

const options = [
  { platformId: "FP_02", name: "公益宝贝" },
  { platformId: "FP_06", name: "腾讯公益" },
];

test("从认账结果平台项目快照提取稳定项目编号", () => {
  assert.equal(extractPlatformProjectCode("公益宝贝 / PP0000012_点绿长江"), "PP0000012");
  assert.equal(extractPlatformProjectCode("PP0000012_点绿长江"), "PP0000012");
  assert.equal(extractPlatformProjectCode("公益宝贝 / 点绿长江"), null);
});

test("单一公益平台未提交金额时自动归属全部开票金额", () => {
  assert.deepEqual(
    normalizeInvoicePlatformAllocations([options[0]], [], "12.34"),
    [{ ...options[0], amount: "12.34" }],
  );
});

test("多公益平台要求归属金额按分精确等于开票金额", () => {
  assert.deepEqual(
    normalizeInvoicePlatformAllocations(options, [
      { platformId: "FP_02", amount: 10.01 },
      { platformId: "FP_06", amount: 2.33 },
    ], "12.34"),
    [
      { ...options[0], amount: "10.01" },
      { ...options[1], amount: "2.33" },
    ],
  );
  assert.throws(
    () => normalizeInvoicePlatformAllocations(options, [
      { platformId: "FP_02", amount: 10 },
      { platformId: "FP_06", amount: 2.33 },
    ], "12.34"),
    InvoicePlatformAllocationValidationError,
  );
});

test("没有公益平台的银行直捐不写入公益平台分配", () => {
  assert.deepEqual(normalizeInvoicePlatformAllocations([], [], "12.34"), []);
  assert.throws(
    () => normalizeInvoicePlatformAllocations([], [{ platformId: "FP_02", amount: 12.34 }], "12.34"),
    InvoicePlatformAllocationValidationError,
  );
});
