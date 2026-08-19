import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  getShanghaiYearDateBounds,
  getShanghaiYearBounds,
  DASHBOARD_METRICS_SQL,
} from "./dashboardMetrics.ts";
import {
  BANK_DONATION_SUMMARY_SQL,
  BANK_DONATION_UNMAPPED_SQL,
} from "./dashboardBankDonations.ts";
import {
  PUBLIC_PLATFORM_SUMMARY_SQL,
  PUBLIC_PLATFORM_UNMAPPED_INCOME_SQL,
} from "./dashboardPublicPlatforms.ts";

test("年度已开票统计使用上海自然年边界", () => {
  assert.deepEqual(getShanghaiYearBounds(2026), {
    start: "2026-01-01 00:00:00",
    end: "2027-01-01 00:00:00",
  });
});

test("日期型入账结果使用上海自然年日期边界", () => {
  assert.deepEqual(getShanghaiYearDateBounds(2026), {
    start: "2026-01-01",
    end: "2027-01-01",
  });
});

test("年度已开票数只按审核通过的原开票请求计数", () => {
  assert.match(DASHBOARD_METRICS_SQL, /status = 'invoice_success'/);
  assert.match(DASHBOARD_METRICS_SQL, /invoiced_at >= \?/);
  assert.match(DASHBOARD_METRICS_SQL, /invoiced_at < \?/);
});

test("年度退款红冲票据数按红冲完成时间计数", () => {
  assert.match(DASHBOARD_METRICS_SQL, /FROM invoice_refund_results refund/);
  assert.match(DASHBOARD_METRICS_SQL, /COUNT\(DISTINCT refund\.invoice_request_id\)/);
  assert.match(DASHBOARD_METRICS_SQL, /refund\.status = 'red_flushed'/);
  assert.match(DASHBOARD_METRICS_SQL, /refund\.red_flushed_at >= \?/);
  assert.match(DASHBOARD_METRICS_SQL, /refund\.red_flushed_at < \?/);
  assert.match(DASHBOARD_METRICS_SQL, /INNER JOIN invoice_requests invoice/);
});

test("待审开票数直接统计当前待审核的开票请求", () => {
  assert.match(DASHBOARD_METRICS_SQL, /status = 'pending_review'/);
  const pendingReviewSql = DASHBOARD_METRICS_SQL.slice(
    DASHBOARD_METRICS_SQL.lastIndexOf("(SELECT COUNT(*)"),
  );
  assert.doesNotMatch(pendingReviewSql, /invoiced_at|red_flushed_at/);
});

test("数据面板接入三项真实统计", () => {
  const dashboardSource = readFileSync(
    new URL("../../src/pages/DashboardPage.tsx", import.meta.url),
    "utf8",
  );
  const appRouterSource = readFileSync(new URL("../router.ts", import.meta.url), "utf8");

  assert.match(dashboardSource, /trpc\.dashboard\.summaryMetrics\.useQuery/);
  assert.match(dashboardSource, /year: selectedYear/);
  assert.match(dashboardSource, /今年退款红冲票据数/);
  assert.doesNotMatch(dashboardSource, /当前可开票数/);
  assert.match(dashboardSource, /pendingReviewCount/);
  assert.match(dashboardSource, /label: "今年退款红冲票据数",[\s\S]*?suffix: null,[\s\S]*?icon: FileX2/);
  assert.match(
    dashboardSource,
    /label: "待审开票数",[\s\S]*?description: summaryMetricsQuery\.error \? "统计加载失败" : null,[\s\S]*?suffix: null/,
  );
  assert.doesNotMatch(dashboardSource, /等待财务人员审核/);
  assert.doesNotMatch(dashboardSource, /本年度累计完成开票/);
  assert.doesNotMatch(dashboardSource, /部分为演示数据/);
  assert.match(dashboardSource, /trpc\.dashboard\.publicPlatformSummary\.useQuery/);
  assert.match(dashboardSource, /trpc\.dashboard\.bankDonationSummary\.useQuery/);
  assert.doesNotMatch(dashboardSource, /const publicPlatformData: InvoiceSummary\[] = \[/);
  assert.doesNotMatch(dashboardSource, /工商银行公益捐赠账户/);
  assert.match(dashboardSource, /finalColumnLabel="年度未开票差额"/);
  assert.match(dashboardSource, /firstColumnLabel="银行"/);
  assert.match(appRouterSource, /dashboard: dashboardRouter/);
});

test("公益平台收入按认账结果分账金额和上海年度范围汇总", () => {
  assert.match(PUBLIC_PLATFORM_SUMMARY_SQL, /SUM\(CAST\(result\.split_amount AS DECIMAL\(18,2\)\)\)/);
  assert.doesNotMatch(PUBLIC_PLATFORM_SUMMARY_SQL, /SUM\([^)]*total_amount/);
  assert.match(PUBLIC_PLATFORM_SUMMARY_SQL, /result\.entry_time >= \?/);
  assert.match(PUBLIC_PLATFORM_SUMMARY_SQL, /result\.entry_time < \?/);
  assert.match(PUBLIC_PLATFORM_SUMMARY_SQL, /result\.income_type = '捐赠收入'/);
  assert.match(PUBLIC_PLATFORM_SUMMARY_SQL, /result\.donation_source = '互联网募捐平台'/);
  assert.match(PUBLIC_PLATFORM_SUMMARY_SQL, /result\.income_type = '订单退款'/);
});

test("公益平台按稳定平台项目编号关联并单列未归属收入", () => {
  assert.match(PUBLIC_PLATFORM_SUMMARY_SQL, /project\.code AS projectCode/);
  assert.match(PUBLIC_PLATFORM_SUMMARY_SQL, /platform\.platform_id AS platformId/);
  assert.match(PUBLIC_PLATFORM_SUMMARY_SQL, /FROM fundraising_platforms platform/);
  assert.match(PUBLIC_PLATFORM_UNMAPPED_INCOME_SQL, /project_map\.platformId IS NULL/);
});

test("公益平台开票统计读取确认开票时保存的平台分配", () => {
  assert.match(PUBLIC_PLATFORM_SUMMARY_SQL, /FROM invoice_platform_allocations allocation/);
  assert.match(PUBLIC_PLATFORM_SUMMARY_SQL, /request\.status = 'invoice_success'/);
  assert.match(PUBLIC_PLATFORM_SUMMARY_SQL, /COUNT\(DISTINCT allocation\.request_id\)/);
});

test("银行直捐完整读取配置银行并对无年度数据的银行补零", () => {
  assert.match(BANK_DONATION_SUMMARY_SQL, /FROM bank_accounts account/);
  assert.match(BANK_DONATION_SUMMARY_SQL, /GROUP BY TRIM\(account\.bank_name\)/);
  assert.match(BANK_DONATION_SUMMARY_SQL, /FROM configured_banks bank/);
  assert.match(BANK_DONATION_SUMMARY_SQL, /LEFT JOIN income_by_bank income/);
  assert.match(BANK_DONATION_SUMMARY_SQL, /LEFT JOIN invoice_by_bank invoice/);
  assert.match(BANK_DONATION_SUMMARY_SQL, /COALESCE\(income\.incomeAmount, 0\.00\)/);
  assert.match(BANK_DONATION_SUMMARY_SQL, /COALESCE\(invoice\.invoicedAmount, 0\.00\)/);
});

test("银行直捐收入按入账结果分账金额和业务字段汇总", () => {
  assert.match(BANK_DONATION_SUMMARY_SQL, /SUM\(CAST\(result\.split_amount AS DECIMAL\(18,2\)\)\)/);
  assert.match(BANK_DONATION_SUMMARY_SQL, /result\.entry_time >= \?/);
  assert.match(BANK_DONATION_SUMMARY_SQL, /result\.entry_time < \?/);
  assert.match(BANK_DONATION_SUMMARY_SQL, /result\.income_type = '捐赠收入'/);
  assert.match(BANK_DONATION_SUMMARY_SQL, /result\.donation_source = '银行直捐'/);
  assert.doesNotMatch(BANK_DONATION_SUMMARY_SQL, /result\.recognition_type = '银行直捐'/);
});

test("银行归属优先读取到账账号并兼容历史流水银行名称", () => {
  assert.match(BANK_DONATION_SUMMARY_SQL, /account\.id = flow\.bank_account_id/);
  assert.match(BANK_DONATION_SUMMARY_SQL, /fallback_bank\.bankName = TRIM\(flow\.bank_name\)/);
  assert.match(
    BANK_DONATION_SUMMARY_SQL,
    /COALESCE\(NULLIF\(TRIM\(account\.bank_name\), ''\), fallback_bank\.bankName\)/,
  );
  assert.match(BANK_DONATION_UNMAPPED_SQL, /fallback_bank\.bankName\) IS NULL/);
});

test("流水开票金额直接读取开票分配且按申请去重计数", () => {
  const invoiceSql = BANK_DONATION_SUMMARY_SQL.slice(
    BANK_DONATION_SUMMARY_SQL.indexOf("invoice_by_bank AS"),
  );
  assert.match(invoiceSql, /FROM invoice_flow_allocations allocation/);
  assert.match(invoiceSql, /SUM\(CAST\(allocation\.invoiced_amount AS DECIMAL\(18,2\)\)\)/);
  assert.match(invoiceSql, /COUNT\(DISTINCT allocation\.request_id\)/);
  assert.match(invoiceSql, /allocation\.status = 'invoiced'/);
  assert.match(invoiceSql, /request\.status = 'invoice_success'/);
  assert.match(invoiceSql, /request\.invoice_method = 'bank_flow'/);
  assert.doesNotMatch(invoiceSql, /JOIN match_results/);
});
