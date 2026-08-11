import assert from "node:assert/strict";
import test from "node:test";
import {
  getInvoiceLookupConsumerLockName,
  getInvoiceOrderLookupConsumerLockName,
  getInvoiceRefundLookupConsumerLockName,
  getInvoiceLookupExecutionMode,
} from "./invoiceLookupQueuePolicy.ts";

test("流水查找整任务持有重任务锁，订单查找按有界阶段分段让行", () => {
  assert.equal(getInvoiceLookupExecutionMode("bank_flow"), "whole_task");
  assert.equal(getInvoiceLookupExecutionMode("order"), "segmented");
});

test("开票查找消费者锁沿用数据库隔离范围且满足 MySQL 名称长度限制", () => {
  const first = getInvoiceLookupConsumerLockName("finance-db:0123456789abcdef:heavy:v1");
  const second = getInvoiceLookupConsumerLockName("finance-db:fedcba9876543210:heavy:v1");

  assert.notEqual(first, second);
  assert.match(first, /^finance-db:[0-9a-f]{16}:invoice-lookup:v1$/);
  assert.ok(first.length <= 64);
  assert.match(
    getInvoiceOrderLookupConsumerLockName("finance-db:0123456789abcdef:heavy:v1"),
    /^finance-db:[0-9a-f]{16}:invoice-order-lookup:v1$/,
  );
  assert.match(
    getInvoiceRefundLookupConsumerLockName("finance-db:0123456789abcdef:heavy:v1"),
    /^finance-db:[0-9a-f]{16}:invoice-refund-lookup:v1$/,
  );
});

test("开票查找消费者锁拒绝脱离共享重任务锁范围的名称", () => {
  assert.throws(
    () => getInvoiceLookupConsumerLockName("ticket:invoice-lookup"),
    /数据库重任务锁名称无效/,
  );
});
