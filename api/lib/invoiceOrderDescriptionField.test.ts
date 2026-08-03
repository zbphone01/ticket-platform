import assert from "node:assert/strict";
import test from "node:test";
import {
  displayInvoiceOrderDescriptionFieldName,
  resolveInvoiceOrderDescriptionFieldName,
} from "./invoiceOrderDescriptionField.ts";

test("优先使用命中规则保存的认账关键字字段名", () => {
  assert.equal(resolveInvoiceOrderDescriptionFieldName({
    description: "公益月捐",
    keywordField: "备注",
    rawData: { 商品名称: "公益月捐" },
  }), "备注");
});

test("历史规则条件失效时按唯一相同值还原原始字段名", () => {
  assert.equal(resolveInvoiceOrderDescriptionFieldName({
    description: "守护候鸟",
    rawData: JSON.stringify({
      订单号: "001",
      商品名称: "守护候鸟",
      备注: "月捐",
    }),
  }), "商品名称");
});

test("多个原始字段值相同时不猜测来源字段", () => {
  assert.equal(resolveInvoiceOrderDescriptionFieldName({
    description: "公益月捐",
    rawData: {
      商品名称: "公益月捐",
      备注: "公益月捐",
    },
  }), "认账关键字");
});

test("快照字段名缺失或异常时使用通用名称", () => {
  assert.equal(displayInvoiceOrderDescriptionFieldName(null), "认账关键字");
  assert.equal(displayInvoiceOrderDescriptionFieldName("  商品名称  "), "商品名称");
  assert.equal(displayInvoiceOrderDescriptionFieldName("x".repeat(101)), "认账关键字");
});
