import assert from "node:assert/strict";
import test from "node:test";
import {
  buildInvoiceTicketInformation,
  formatRecognitionProjectSummary,
  resolveInvoiceTicketIdentity,
} from "../../src/lib/invoiceTicketInformation.ts";

test("项目信息和捐赠日期默认都写入票据预览", () => {
  const result = buildInvoiceTicketInformation({
    autoFillProjectInfo: true,
    autoFillDonationDate: true,
    recognitionProjectNames: ["NC项目A", "NC项目B"],
    donationDate: "2026-08-14",
  });

  assert.equal(result.remarks, "NC项目A 等");
  assert.match(result.otherInfo, /捐赠日期：2026-08-14/);
});

test("关闭项目信息只清空票据备注", () => {
  const result = buildInvoiceTicketInformation({
    autoFillProjectInfo: false,
    autoFillDonationDate: true,
    recognitionProjectNames: ["NC项目A"],
    donationDate: "2026-08-14",
  });

  assert.equal(result.remarks, "");
  assert.match(result.otherInfo, /捐赠日期：2026-08-14/);
});

test("关闭捐赠日期会移除整行日期信息", () => {
  const result = buildInvoiceTicketInformation({
    autoFillProjectInfo: true,
    autoFillDonationDate: false,
    recognitionProjectNames: ["NC项目A"],
    donationDate: "2026-08-14",
  });

  assert.equal(result.remarks, "NC项目A");
  assert.doesNotMatch(result.otherInfo, /捐赠日期/);
  assert.equal(result.otherInfo.split("\n").length, 2);
});

test("两项都关闭时仍保留票据固定其他信息", () => {
  const result = buildInvoiceTicketInformation({
    autoFillProjectInfo: false,
    autoFillDonationDate: false,
    recognitionProjectNames: ["NC项目A"],
    donationDate: "2026-08-14",
  });

  assert.equal(result.remarks, "");
  assert.equal(
    result.otherInfo,
    "110100\n北京市企业家环保基金会统一社会信用代码： 53110000682855355J",
  );
});

test("项目摘要去空、去重并保留稳定顺序", () => {
  assert.equal(
    formatRecognitionProjectSummary([" NC项目A ", "", "NC项目A", "NC项目B"]),
    "NC项目A 等",
  );
  assert.equal(formatRecognitionProjectSummary([]), "-");
});

test("自定义复核人和填写的票据代码、收款人统一进入预览", () => {
  const result = resolveInvoiceTicketIdentity({
    ticketCodeSnapshot: "PJ-2026-01",
    reviewerModeSnapshot: "custom",
    customReviewerSnapshot: "复核员甲",
    payeeSnapshot: "收款员乙",
    reviewerAccount: "finance01",
    legacyTicketCode: "xxxxxxxx",
    legacyReviewer: "待审核",
    legacyPayee: "申请人",
  });

  assert.deepEqual(result, {
    ticketCode: "PJ-2026-01",
    reviewer: "复核员甲",
    payee: "收款员乙",
  });
});

test("审核账号模式在待审时使用当前账号，开票后使用固化账号", () => {
  const pending = resolveInvoiceTicketIdentity({
    ticketCodeSnapshot: "PJ-01",
    reviewerModeSnapshot: "review_account",
    customReviewerSnapshot: "",
    payeeSnapshot: "收款员",
    reviewerAccount: null,
    currentReviewerAccount: "finance01",
    legacyTicketCode: "xxxxxxxx",
    legacyReviewer: "待审核",
    legacyPayee: "申请人",
  });
  const issued = resolveInvoiceTicketIdentity({
    ticketCodeSnapshot: "PJ-01",
    reviewerModeSnapshot: "review_account",
    customReviewerSnapshot: "",
    payeeSnapshot: "收款员",
    reviewerAccount: "admin02",
    currentReviewerAccount: "finance01",
    legacyTicketCode: "xxxxxxxx",
    legacyReviewer: "已审核",
    legacyPayee: "申请人",
  });

  assert.equal(pending.reviewer, "finance01");
  assert.equal(issued.reviewer, "admin02");
});

test("历史申请没有新快照时保持原票据显示", () => {
  const result = resolveInvoiceTicketIdentity({
    ticketCodeSnapshot: null,
    reviewerModeSnapshot: null,
    customReviewerSnapshot: null,
    payeeSnapshot: null,
    reviewerAccount: null,
    legacyTicketCode: "xxxxxxxx",
    legacyReviewer: "已审核",
    legacyPayee: "历史申请人",
  });

  assert.deepEqual(result, {
    ticketCode: "xxxxxxxx",
    reviewer: "已审核",
    payee: "历史申请人",
  });
});

test("新申请的空票据代码或收款人显示占位符", () => {
  const result = resolveInvoiceTicketIdentity({
    ticketCodeSnapshot: " ",
    reviewerModeSnapshot: "custom",
    customReviewerSnapshot: "复核员",
    payeeSnapshot: "",
    reviewerAccount: null,
    legacyTicketCode: "xxxxxxxx",
    legacyReviewer: "待审核",
    legacyPayee: "申请人",
  });

  assert.equal(result.ticketCode, "-");
  assert.equal(result.payee, "-");
});
