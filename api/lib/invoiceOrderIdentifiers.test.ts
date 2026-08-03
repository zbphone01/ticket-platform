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

test("按上传字段快照提取四类非空单号", () => {
  assert.deepEqual(collectInvoiceOrderIdentifiers({
    billNo: "storage-order",
    rawData: {
      原订单号: "0001",
      财务流水: "F-1",
      业务流水: "",
      商户订单: "M-1",
    },
    fieldSnapshot: {
      version: 1,
      primaryOrder: "原订单号",
      financialFlow: "财务流水",
      businessFlow: "业务流水",
      merchantOrder: "商户订单",
    },
  }), [
    { identifierType: "primary_order", identifierValue: "0001" },
    { identifierType: "financial_flow", identifierValue: "F-1" },
    { identifierType: "merchant_order", identifierValue: "M-1" },
  ]);
});

test("未配置额外字段时使用现有订单号，不额外生成空索引", () => {
  assert.deepEqual(collectInvoiceOrderIdentifiers({
    billNo: "BASE-100",
    rawData: {},
    fieldSnapshot: { version: 1, primaryOrder: "订单号", financialFlow: "", businessFlow: "", merchantOrder: "" },
  }), [
    { identifierType: "primary_order", identifierValue: "BASE-100" },
  ]);
});

test("已认账窄表每条订单只生成一行并保留空单号", () => {
  assert.deepEqual(buildRecognizedInvoiceOrderProjection({
    billNo: "BASE-100",
    rawData: { 财务流水: "F-1", 商户订单: "M-1" },
    fieldSnapshot: {
      version: 1,
      primaryOrder: "订单号",
      financialFlow: "财务流水",
      businessFlow: "业务流水",
      merchantOrder: "商户订单",
    },
  }), {
    primaryOrderNo: "BASE-100",
    financialFlowNo: "F-1",
    businessFlowNo: null,
    merchantOrderNo: "M-1",
  });
});
