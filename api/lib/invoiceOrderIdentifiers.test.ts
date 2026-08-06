import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRecognizedInvoiceOrderProjection,
  collectInvoiceOrderIdentifiers,
  labelInvoiceOrderIdentifiers,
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

test("候选单号使用上传字段快照中的实际名称", () => {
  assert.deepEqual(labelInvoiceOrderIdentifiers([
    { type: "order_no", value: "F-001" },
    { type: "other_order_no_1", value: "B-001" },
    { type: "other_order_no_2", value: "M-001" },
  ], {
    version: 2,
    orderNo: "账务流水号",
    otherOrderNo1: "业务流水号",
    otherOrderNo2: "商户订单号",
  }), [
    { type: "order_no", value: "F-001", fieldName: "账务流水号" },
    { type: "other_order_no_1", value: "B-001", fieldName: "业务流水号" },
    { type: "other_order_no_2", value: "M-001", fieldName: "商户订单号" },
  ]);
});

test("候选单号不显示空值并兼容缺少实际名称的历史快照", () => {
  assert.deepEqual(labelInvoiceOrderIdentifiers([
    { type: "order_no", value: "ORDER-001" },
    { type: "other_order_no_1", value: "" },
    { type: "other_order_no_2", value: "M-001" },
  ], null), [
    { type: "order_no", value: "ORDER-001", fieldName: "订单号" },
    { type: "other_order_no_2", value: "M-001", fieldName: "其他单号2" },
  ]);
});

test("候选中已固化的实际名称不随之后的字段配置变化", () => {
  assert.deepEqual(labelInvoiceOrderIdentifiers([
    { type: "order_no", value: "F-001", fieldName: "原账务流水号" },
  ], {
    version: 2,
    orderNo: "新账务流水号",
    otherOrderNo1: "",
    otherOrderNo2: "",
  }), [
    { type: "order_no", value: "F-001", fieldName: "原账务流水号" },
  ]);
});

test("升级前四类候选只保留迁移后对应的三个单号", () => {
  assert.deepEqual(labelInvoiceOrderIdentifiers([
    { type: "primary_order", value: "P-001" },
    { type: "financial_flow", value: "F-001" },
    { type: "business_flow", value: "B-001" },
    { type: "merchant_order", value: "M-001" },
  ], {
    version: 2,
    orderNo: "订单号",
    otherOrderNo1: "账务流水号",
    otherOrderNo2: "业务流水号",
  }), [
    { type: "order_no", value: "P-001", fieldName: "订单号" },
    { type: "other_order_no_1", value: "F-001", fieldName: "账务流水号" },
    { type: "other_order_no_2", value: "B-001", fieldName: "业务流水号" },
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
