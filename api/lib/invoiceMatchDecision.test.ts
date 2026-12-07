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
  const badge = readFileSync(new URL("../../src/components/InvoiceStatusBadge.tsx", import.meta.url), "utf8");
  assert.match(badge, /action\?\.pending \? LoaderCircle : StatusIcon/);
  assert.match(recordsPageSource, /匹配失败，点击进行重试/);
  assert.match(badge, /action.pending \? action.pendingDescription : action.title/);
  assert.match(recordsPageSource, /pendingDescription: "正在重新进入查找队列"/);
});

test("订单部分匹配失败可查看并提交已成功候选", () => {
  const orderServiceSource = readFileSync(
    new URL("./invoiceOrderService.ts", import.meta.url),
    "utf8",
  );
  const recordsPageSource = readFileSync(
    new URL("../../src/pages/InvoiceRecordsPage.tsx", import.meta.url),
    "utf8",
  );
  const confirmationPageSource = readFileSync(
    new URL("../../src/pages/InvoiceOrderConfirmationPage.tsx", import.meta.url),
    "utf8",
  );

  assert.match(orderServiceSource, /decideInvoiceOrderMatchFinalization\(evaluatedMatches\)/);
  assert.match(orderServiceSource, /isInvoiceOrderConfirmationStatus\(request\.status\)/);
  assert.ok(
    orderServiceSource.indexOf("INSERT INTO invoice_order_candidates")
      < orderServiceSource.indexOf("SET status = 'pending_confirmation', failure_code = NULL"),
    "应先保存已找到的订单候选，再将申请转入待确认",
  );
  assert.match(recordsPageSource, /if \(record\.status === "match_failed"\) return undefined;/);
  assert.match(recordsPageSource, /\/invoices\/\$\{record\.id\}\/order-confirm/);
  assert.match(confirmationPageSource, /confirmation\.status !== "match_failed"/);
  assert.match(confirmationPageSource, /该订单明细无匹配结果/);
  assert.match(confirmationPageSource, /确认成功订单并提交审核/);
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
  assert.match(recordsPageSource, /flowInfo: record\.invoiceMethod !== "bank_flow" \? null/);
});

test("开票成功状态进入只包含票据预览和申请人信息的成功页", () => {
  const recordsPageSource = readFileSync(
    new URL("../../src/pages/InvoiceRecordsPage.tsx", import.meta.url),
    "utf8",
  );
  const appSource = readFileSync(
    new URL("../../src/App.tsx", import.meta.url),
    "utf8",
  );
  const successPageSource = readFileSync(
    new URL("../../src/pages/InvoiceSuccessPage.tsx", import.meta.url),
    "utf8",
  );
  const applicantInformationSource = readFileSync(
    new URL("../../src/components/InvoiceApplicantInformation.tsx", import.meta.url),
    "utf8",
  );

  assert.match(recordsPageSource, /record\.status === "invoice_success"/);
  assert.match(recordsPageSource, /\/invoices\/\$\{record\.id\}\/success/);
  assert.match(appSource, /path="\/invoices\/:invoiceId\/success" element=\{<InvoiceSuccessPage \/>\}/);
  const previewSection = readFileSync(new URL("../../src/components/InvoicePreviewSection.tsx", import.meta.url), "utf8");
  const detail = readFileSync(new URL("../../src/components/InvoiceDetailPageContent.tsx", import.meta.url), "utf8");
  assert.match(successPageSource, /<InvoiceDetailPageContent/);
  assert.match(detail, /stage=\{pending \? "review" : "success"\}/);
  assert.match(previewSection, />\s*票据预览\s*</);
  assert.match(previewSection, /<span[^>]*>\s*查看真票\s*<\/span>/);
  assert.doesNotMatch(successPageSource, />\s*实际开票金额\s*</);
  assert.match(detail, /<InvoiceApplicantInformation/);
  assert.match(previewSection, /maskIdentifiers=\{false\}/);
  assert.doesNotMatch(successPageSource, /InvoiceRequestMatchResult/);
  assert.doesNotMatch(successPageSource, /驳回开票|确认开票/);
  for (const label of ["申请人姓名", "申请人手机号", "申请人邮箱", "邮寄地址", "备注", "支付凭证"]) {
    assert.match(applicantInformationSource, new RegExp(label));
  }
  assert.match(applicantInformationSource, /\/api\/invoices\/\$\{requestId\}\/payment-voucher/);
  assert.match(successPageSource, /requestId=\{requestId\}/);
});

test("开票审核的订单明细展示与待确认页一致的平台项目名称", () => {
  const reviewPageSource = readFileSync(
    new URL("../../src/pages/InvoiceReviewPage.tsx", import.meta.url),
    "utf8",
  );

  assert.match(reviewPageSource, />平台项目名称<\/th>/);
  assert.match(reviewPageSource, /orderCandidateByBillDetailId/);
  assert.match(reviewPageSource, /platformProjectNames\.join\("、"\)/);
  assert.doesNotMatch(reviewPageSource, /allocation\.descriptionFieldName/);
  assert.doesNotMatch(reviewPageSource, /allocation\.description\s*\|\|/);
});

test("待审核页在票据预览下方展示共用申请人信息", () => {
  const reviewPageSource = readFileSync(
    new URL("../../src/pages/InvoiceReviewPage.tsx", import.meta.url),
    "utf8",
  );

  const previewPosition = reviewPageSource.indexOf('<InvoicePreviewSection stage="review"');
  const applicantPosition = reviewPageSource.indexOf("<InvoiceApplicantInformation");
  const actionsPosition = reviewPageSource.search(/<InvoiceReviewActions\b/);
  assert.ok(previewPosition >= 0 && applicantPosition > previewPosition && actionsPosition > applicantPosition);
  assert.match(reviewPageSource, /requestId=\{requestId\}/);
  assert.match(reviewPageSource, /applicantId=\{review\.applicantId\}/);
  assert.match(reviewPageSource, /remarks=\{review\.remarks\}/);
});

test("确认开票保存公益平台归属且多平台金额合计必须一致", () => {
  const reviewPageSource = readFileSync(
    new URL("../../src/pages/InvoiceReviewPage.tsx", import.meta.url),
    "utf8",
  );
  const invoiceRouterSource = readFileSync(new URL("../invoiceRouter.ts", import.meta.url), "utf8");
  const flowServiceSource = readFileSync(new URL("./invoiceFlowService.ts", import.meta.url), "utf8");
  const orderServiceSource = readFileSync(new URL("./invoiceOrderService.ts", import.meta.url), "utf8");

  assert.match(reviewPageSource, />公益平台归属</);
  assert.match(reviewPageSource, /platformAllocationTotalCents === expectedPlatformAllocationCents/);
  assert.match(reviewPageSource, /platformAllocations: buildPlatformAllocations\(\)/);
  assert.match(invoiceRouterSource, /platformAllocations: z\.array/);
  assert.match(flowServiceSource, /saveInvoicePlatformAllocations\(connection, requestId/);
  assert.match(orderServiceSource, /saveInvoicePlatformAllocations\(connection, requestId/);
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
