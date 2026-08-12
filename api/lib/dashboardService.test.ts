import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  getShanghaiYearBounds,
  DASHBOARD_METRICS_SQL,
} from "./dashboardMetrics.ts";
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

test("年度已开票数只按审核通过的原开票请求计数", () => {
  assert.match(DASHBOARD_METRICS_SQL, /status = 'invoice_success'/);
  assert.match(DASHBOARD_METRICS_SQL, /invoiced_at >= \?/);
  assert.match(DASHBOARD_METRICS_SQL, /invoiced_at < \?/);
});

test("年度退款红冲票据数按红冲完成时间计数", () => {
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
  assert.doesNotMatch(dashboardSource, /const publicPlatformData: InvoiceSummary\[] = \[/);
  assert.match(dashboardSource, /finalColumnLabel="年度未开票差额"/);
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
