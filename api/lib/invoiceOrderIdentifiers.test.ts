import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRecognizedInvoiceOrderProjection,
  collectInvoiceOrderIdentifiers,
  normalizeInvoiceOrderIdentifier,
  normalizeInvoiceOrderInputs,
} from "./invoiceOrderIdentifiers.ts";

test("单号清理保留前导零并去除表格文本标记", () => {
  assert.equal(normalizeInvoiceOrderIdentifier("  '0012300'  "), "0012300");
  assert.deepEqual(normalizeInvoiceOrderInputs([" 001 ", "001", "`ABC`", ""]), ["001", "ABC"]);
});

test("按上传字段快照提取三类非空单号", () => {
  assert.deepEqual(collectInvoiceOrderIdentifiers({
    billNo: "storage-order",
    rawData: {
      原订单号: "0001",
      其他单号列一: "O-1",
      其他单号列二: "O-2",
    },
    fieldSnapshot: {
      version: 2,
      orderNo: "原订单号",
      otherOrderNo1: "其他单号列一",
      otherOrderNo2: "其他单号列二",
    },
  }), [
    { identifierType: "order_no", identifierValue: "0001" },
    { identifierType: "other_order_no_1", identifierValue: "O-1" },
    { identifierType: "other_order_no_2", identifierValue: "O-2" },
  ]);
});

test("未配置额外字段时使用现有订单号，不额外生成空索引", () => {
  assert.deepEqual(collectInvoiceOrderIdentifiers({
    billNo: "BASE-100",
    rawData: {},
    fieldSnapshot: { version: 2, orderNo: "订单号", otherOrderNo1: "", otherOrderNo2: "" },
  }), [
    { identifierType: "order_no", identifierValue: "BASE-100" },
  ]);
});

test("已认账窄表每条订单只生成一行并保留空单号", () => {
  assert.deepEqual(buildRecognizedInvoiceOrderProjection({
    billNo: "BASE-100",
    rawData: { 其他单号列一: "O-1", 其他单号列二: "O-2" },
    fieldSnapshot: {
      version: 2,
      orderNo: "订单号",
      otherOrderNo1: "其他单号列一",
      otherOrderNo2: "其他单号列二",
    },
  }), {
    orderNo: "BASE-100",
    otherOrderNo1: "O-1",
    otherOrderNo2: "O-2",
  });
});
