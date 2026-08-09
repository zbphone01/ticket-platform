import assert from "node:assert/strict";
import test from "node:test";
import { collectInvoiceOrderPlatformProjectNames } from "./invoiceOrderPlatformProjects.ts";

test("直接认账订单读取认账结果的平台项目名称", () => {
  assert.deepEqual(collectInvoiceOrderPlatformProjectNames(
    [101],
    new Map([[101, "守护长江的微笑"]]),
  ), ["守护长江的微笑"]);
});

test("拆分子明细的平台项目名称按认账结果顺序去重", () => {
  assert.deepEqual(collectInvoiceOrderPlatformProjectNames(
    [201, 202, 203, 204],
    new Map([
      [201, "绿色家园"],
      [202, "绿色家园"],
      [203, " 乡村教育 "],
      [204, ""],
    ]),
  ), ["绿色家园", "乡村教育"]);
});
