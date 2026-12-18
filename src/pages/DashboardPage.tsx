import { Link, useSearchParams } from "react-router";
import {
  CheckCircle2,
  Clock3,
  FileX2,
  HandHeart,
  Landmark,
} from "lucide-react";
import { currentYear, DashboardYearSelect, getDashboardYear } from "../components/DashboardYearSelect";
import { trpc } from "../providers/trpc";

type InvoiceSummary = {
  id?: string;
  detailUrl?: string;
  name: string;
  incomeAmount: number;
  invoicedAmount: number;
  invoicedCount: number;
  availableAmount: number;
};

type InvoiceSummaryTotals = Pick<
  InvoiceSummary,
  "incomeAmount" | "invoicedAmount" | "invoicedCount" | "availableAmount"
>;

const publicPlatformDetailPaths = new Map([
  ["美团公益", "/dashboard/meituan"],
  ["公益宝贝", "/dashboard/gongyi-baobei"],
]);

const metricAccentStyles = {
  sky: {
    icon: "dashboard-icon",
    glow: "ui-bg-sky-100",
    value: "ui-text-sky-950",
  },
  emerald: {
    icon: "dashboard-icon-bg-emerald-100",
    glow: "ui-bg-emerald-100",
    value: "ui-text-emerald-950",
  },
  amber: {
    icon: "dashboard-icon-bg-amber-100",
    glow: "ui-bg-amber-100",
    value: "ui-text-amber-950",
  },
  rose: {
    icon: "dashboard-icon-bg-rose-100",
    glow: "ui-bg-rose-100",
    value: "ui-text-rose-950",
  },
} as const;

function formatAmount(amount: number) {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: 2,
  }).format(amount);
}

function formatCount(count: number) {
  return new Intl.NumberFormat("zh-CN").format(count);
}

function SummaryTable({
  title,
  description,
  firstColumnLabel,
  finalColumnLabel = "可开票金额",
  data,
  totals: providedTotals,
  emptyMessage = "暂无数据",
  icon: Icon,
  iconClassName,
}: {
  title: string;
  description: string;
  firstColumnLabel: string;
  finalColumnLabel?: string;
  data: InvoiceSummary[];
  totals?: InvoiceSummaryTotals;
  emptyMessage?: string;
  icon: typeof HandHeart;
  iconClassName: string;
}) {
  const totals = providedTotals || data.reduce(
    (result, item) => ({
      incomeAmount: result.incomeAmount + item.incomeAmount,
      invoicedAmount: result.invoicedAmount + item.invoicedAmount,
      invoicedCount: result.invoicedCount + item.invoicedCount,
      availableAmount: result.availableAmount + item.availableAmount,
    }),
    { incomeAmount: 0, invoicedAmount: 0, invoicedCount: 0, availableAmount: 0 },
  );

  return (
    <article className="panel">
      <header className="dashboard-header">
        <span className={`dashboard-row ${iconClassName}`}>
          <Icon className="icon-medium" aria-hidden="true" />
        </span>
        <div className="ui-min-w-0">
          <h2 className="section-title">{title}</h2>
          <p className="help-text ui-mt-1">{description}</p>
        </div>
      </header>

      <div className="table-scroll">
        <table className="dashboard-table">
          <thead>
            <tr className="table-heading">
              <th className="ui-px-6-py-3-5">{firstColumnLabel}</th>
              <th className="dashboard-th">收入金额</th>
              <th className="dashboard-th">开票金额</th>
              <th className="dashboard-th">已开票数量</th>
              <th className="dashboard-th-px-6">{finalColumnLabel}</th>
            </tr>
          </thead>
          <tbody className="ui-divide-y-divide-slate-100">
            {data.length === 0 ? (
              <tr>
                <td colSpan={5} className="dashboard-td">
                  {emptyMessage}
                </td>
              </tr>
            ) : data.map((item) => (
              <tr key={item.id || item.name} className="dashboard-tr">
                <td className="table-name summary-end-cell">
                  {item.detailUrl ? (
                    <Link
                      to={item.detailUrl}
                      className="dashboard-link"
                    >
                      {item.name}
                    </Link>
                  ) : item.name}
                </td>
                <td className="table-value summary-number-cell">
                  {formatAmount(item.incomeAmount)}
                </td>
                <td className="table-value summary-number-cell">
                  {formatAmount(item.invoicedAmount)}
                </td>
                <td className="table-value summary-number-cell">
                  {formatCount(item.invoicedCount)} 笔
                </td>
                <td className="table-value-emphasis summary-end-cell">
                  {formatAmount(item.availableAmount)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="dashboard-tr-border-t">
              <td className="dashboard-td-px-6">合计</td>
              <td className="table-total summary-number-cell">
                {formatAmount(totals.incomeAmount)}
              </td>
              <td className="table-total summary-number-cell">
                {formatAmount(totals.invoicedAmount)}
              </td>
              <td className="table-total summary-number-cell">
                {formatCount(totals.invoicedCount)} 笔
              </td>
              <td className="table-value-emphasis summary-end-cell">
                {formatAmount(totals.availableAmount)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </article>
  );
}

export default function DashboardPage() {
  const [params, setParams] = useSearchParams();
  const selectedYear = getDashboardYear(params);
  const summaryMetricsQuery = trpc.dashboard.summaryMetrics.useQuery({
    year: selectedYear,
  });
  const publicPlatformSummaryQuery = trpc.dashboard.publicPlatformSummary.useQuery({
    year: selectedYear,
  });
  const bankDonationSummaryQuery = trpc.dashboard.bankDonationSummary.useQuery({
    year: selectedYear,
  });
  const publicPlatformData: InvoiceSummary[] = (publicPlatformSummaryQuery.data?.items || []).map((item) => {
    const detailPath = publicPlatformDetailPaths.get(item.name.trim());
    return {
      id: item.platformId,
      detailUrl: detailPath ? `${detailPath}?year=${selectedYear}` : undefined,
      name: item.name,
      incomeAmount: item.incomeAmount,
      invoicedAmount: item.invoicedAmount,
      invoicedCount: item.invoicedCount,
      availableAmount: item.availableAmount,
    };
  });
  const unmappedIncome = publicPlatformSummaryQuery.data?.unmappedIncome;
  const publicPlatformDescription = publicPlatformSummaryQuery.error
    ? "公益平台统计加载失败"
    : unmappedIncome && unmappedIncome.resultCount > 0
      ? `按认账设置汇总 ${selectedYear} 年度收入与开票情况；另有 ${formatCount(unmappedIncome.resultCount)} 条入账结果未归属公益平台`
      : `按认账设置汇总 ${selectedYear} 年度收入与开票情况`;
  const bankDonationData: InvoiceSummary[] = (bankDonationSummaryQuery.data?.items || []).map((item) => ({
    id: item.bankName,
    name: item.bankName,
    incomeAmount: item.incomeAmount,
    invoicedAmount: item.invoicedAmount,
    invoicedCount: item.invoicedCount,
    availableAmount: item.availableAmount,
  }));
  const unmappedBankDonation = bankDonationSummaryQuery.data?.unmapped;
  const unmappedBankDonationParts = [
    unmappedBankDonation && unmappedBankDonation.incomeResultCount > 0
      ? `${formatCount(unmappedBankDonation.incomeResultCount)} 条直捐入账结果`
      : null,
    unmappedBankDonation && unmappedBankDonation.invoicedCount > 0
      ? `${formatCount(unmappedBankDonation.invoicedCount)} 张流水开票`
      : null,
  ].filter((item): item is string => Boolean(item));
  const bankDonationDescription = bankDonationSummaryQuery.error
    ? "银行直捐统计加载失败"
    : `按认账平台银行/到账账号设置汇总 ${selectedYear} 年度直捐收入与流水开票${
      unmappedBankDonationParts.length > 0
        ? `；另有 ${unmappedBankDonationParts.join("、")} 未归属配置银行`
        : ""
    }`;
  const ticketMetrics = [
    {
      label: "今年已开票数",
      value: summaryMetricsQuery.data?.issuedCount,
      description: summaryMetricsQuery.error ? "统计加载失败" : null,
      suffix: null,
      isReal: true,
      icon: CheckCircle2,
      accent: "sky",
    },
    {
      label: "今年退款红冲票据数",
      value: summaryMetricsQuery.data?.redFlushedCount,
      description: summaryMetricsQuery.error ? "统计加载失败" : null,
      suffix: null,
      isReal: true,
      icon: FileX2,
      accent: "rose",
    },
    {
      label: "待审开票数",
      value: summaryMetricsQuery.data?.pendingReviewCount,
      description: summaryMetricsQuery.error ? "统计加载失败" : null,
      suffix: null,
      isReal: true,
      icon: Clock3,
      accent: "amber",
    },
  ] as const;

  return (
    <section aria-labelledby="dashboard-title">
      <div className="dashboard-row-mb-6">
        <div>
          <h1 id="dashboard-title" className="page-title">数据面板</h1>
        </div>
        <div className="dashboard-row-flex">
          <DashboardYearSelect selectedYear={selectedYear} onYearChange={(year) => setParams({ year }, { replace: true })} />
        </div>
      </div>

      <section aria-label="票据数量">
        <div className="dashboard-grid">
          {ticketMetrics.map((metric) => {
            const Icon = metric.icon;
            const styles = metricAccentStyles[metric.accent];
            const metricLabel = selectedYear !== currentYear
              ? metric.label.replace("今年", `${selectedYear}年`)
              : metric.label;
            return (
              <article
                key={metric.label}
                className="dashboard-article"
              >
                <span
                  className={`dashboard-badge ${styles.glow}`}
                  aria-hidden="true"
                />
                <div className="dashboard-row-flex-items-start">
                  <div>
                    <p className="dashboard-p">{metricLabel}</p>
                    <p className={`dashboard-p-mt-3 ${styles.value}`}>
                      {metric.value === undefined ? "—" : formatCount(metric.value)}
                      {metric.suffix ? (
                        <span className="dashboard-label">{metric.suffix}</span>
                      ) : null}
                    </p>
                    {metric.description ? (
                      <p className={`ui-mt-3-text-xs ${summaryMetricsQuery.error && metric.isReal ? "ui-text-rose-500" : "ui-text-slate-400"}`}>
                        {metric.description}
                      </p>
                    ) : null}
                  </div>
                  <span className={`dashboard-row-flex-size-11 ${styles.icon}`}>
                    <Icon className="icon-medium" aria-hidden="true" />
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <div className="ui-mt-6-space-y-6">
        <SummaryTable
          title="公益平台开票数据"
          description={publicPlatformDescription}
          firstColumnLabel="公益平台"
          finalColumnLabel="年度未开票差额"
          data={publicPlatformData}
          totals={publicPlatformSummaryQuery.data?.totals}
          emptyMessage={publicPlatformSummaryQuery.isLoading ? "正在加载公益平台统计..." : "暂无公益平台数据"}
          icon={HandHeart}
          iconClassName="dashboard-summary-table"
        />
        <SummaryTable
          title="银行直捐开票数据"
          description={bankDonationDescription}
          firstColumnLabel="银行"
          finalColumnLabel="年度未开票差额"
          data={bankDonationData}
          totals={bankDonationSummaryQuery.data?.totals}
          emptyMessage={bankDonationSummaryQuery.isLoading ? "正在加载银行直捐统计..." : "暂无银行配置"}
          icon={Landmark}
          iconClassName="dashboard-summary-table-bg-emerald-50"
        />
      </div>
    </section>
  );
}
