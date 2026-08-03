import assert from "node:assert/strict";
import test from "node:test";
import { formatInvoiceOrderPlatformProject } from "./invoiceOrderRemarks.ts";

test("订单开票备注去除公益平台和平台项目编码", () => {
  assert.equal(
    formatInvoiceOrderPlatformProject("公益宝贝 / PP0000120_守护栖息地任鸟飞"),
    "公益宝贝 / 守护栖息地任鸟飞",
  );
  assert.equal(
    formatInvoiceOrderPlatformProject("FP_01_公益宝贝 / PP0000120_守护栖息地任鸟飞"),
    "公益宝贝 / 守护栖息地任鸟飞",
  );
});
test("缺少公益平台时仍展示平台项目或 NC 项目名称", () => {
  assert.equal(formatInvoiceOrderPlatformProject("PP0000150_守护栖息地任鸟飞（长期）"), "守护栖息地任鸟飞（长期）");
  assert.equal(formatInvoiceOrderPlatformProject("PM2101001_守护栖息地任鸟飞(任鸟飞)"), "守护栖息地任鸟飞(任鸟飞)");
  assert.equal(formatInvoiceOrderPlatformProject(null), "");
});
