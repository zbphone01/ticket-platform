import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  shouldRequireFlowConfirmation,
  shouldWaitForRecognition,
} from "./invoiceMatchDecision.ts";

test("没有匹配流水时不进入等待认账", () => {
  assert.equal(shouldWaitForRecognition([]), false);
});

test("存在未认账的匹配流水时进入等待认账", () => {
  assert.equal(shouldWaitForRecognition([
    { recognitionStatus: "recognized" },
    { recognitionStatus: "unrecognized" },
  ]), true);
});

test("匹配流水均已认账时不进入等待认账", () => {
  assert.equal(shouldWaitForRecognition([
    { recognitionStatus: "recognized" },
  ]), false);
});

test("等待认账不再受自动复查次数或 24 小时窗口限制", () => {
  assert.equal(shouldWaitForRecognition([
    { recognitionStatus: "unrecognized" },
  ]), true);
});

test("等待认账任务静止并由人工接口重新入队", () => {
  const serviceSource = readFileSync(
    new URL("./invoiceFlowService.ts", import.meta.url),
    "utf8",
  );
  const queueSource = readFileSync(
    new URL("./invoiceMatchQueue.ts", import.meta.url),
    "utf8",
  );
  const recordsPageSource = readFileSync(
    new URL("../../src/pages/InvoiceRecordsPage.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(serviceSource, /DATE_ADD\(NOW\(\), INTERVAL 5 MINUTE\)/);
  assert.match(serviceSource, /eventReason: "人工启动认账复查"/);
  assert.match(queueSource, /suspendAutomaticRecognitionRechecks/);
  assert.match(queueSource, /request\.status = 'waiting_recognition'/);
  assert.match(recordsPageSource, /trpc\.invoice\.recheckRecognition/);
  assert.doesNotMatch(recordsPageSource, /\["queued", "matching", "waiting_recognition"\]/);
});

test("订单匹配失败由申请人点击状态胶囊重新入队", () => {
  const orderServiceSource = readFileSync(
    new URL("./invoiceOrderService.ts", import.meta.url),
    "utf8",
  );
  const routerSource = readFileSync(
    new URL("../invoiceRouter.ts", import.meta.url),
    "utf8",
  );
  const recordsPageSource = readFileSync(
    new URL("../../src/pages/InvoiceRecordsPage.tsx", import.meta.url),
    "utf8",
  );
  assert.match(orderServiceSource, /export async function retryInvoiceOrderMatch/);
  assert.match(orderServiceSource, /DELETE FROM invoice_order_candidates WHERE request_id = \?/);
  assert.match(orderServiceSource, /"人工重新查找订单"/);
  assert.match(routerSource, /method === "order"/);
  assert.match(routerSource, /retryInvoiceOrderMatch\(input\.requestId/);
  assert.match(recordsPageSource, /const RetryIcon = retryPending \? LoaderCircle : AlertCircle/);
  assert.match(recordsPageSource, /匹配失败，点击进行重试/);
  assert.match(recordsPageSource, /title=\{retryPending \? "正在重新进入查找队列" : "点击进行重试"\}/);
  assert.doesNotMatch(recordsPageSource, /record\.failureMessage/);
});

test("开票记录列表合并展示流水信息并只保留订单号列", () => {
  const recordsPageSource = readFileSync(
    new URL("../../src/pages/InvoiceRecordsPage.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(recordsPageSource, />银行<\/th>/);
  assert.doesNotMatch(recordsPageSource, /到账户名\/订单号/);
  assert.match(recordsPageSource, />流水号<\/th>/);
  assert.match(recordsPageSource, />订单号<\/th>/);
  assert.match(recordsPageSource, /record\.selectedCounterpartyName \|\| record\.accountName \|\| "-"/);
  assert.match(recordsPageSource, /record\.invoiceMethod === "order" \? null/);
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
