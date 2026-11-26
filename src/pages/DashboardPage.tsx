import { Link, useSearchParams } from "react-router";
import {
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock3,
  FileX2,
  HandHeart,
  Landmark,
} from "lucide-react";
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

const currentYear = Number(new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
}).format(new Date()));
const availableYears = Array.from({ length: 5 }, (_, index) => currentYear - index);

export function getDashboardYear(params: URLSearchParams) {
  const year = Number(params.get("year"));
  return availableYears.includes(year) ? year : currentYear;
}

const metricAccentStyles = {
  sky: {
    icon: "bg-sky-100 text-sky-700 ring-sky-200",
    glow: "bg-sky-100",
    value: "text-sky-950",
  },
  emerald: {
    icon: "bg-emerald-100 text-emerald-700 ring-emerald-200",
    glow: "bg-emerald-100",
    value: "text-emerald-950",
  },
  amber: {
    icon: "bg-amber-100 text-amber-700 ring-amber-200",
    glow: "bg-amber-100",
    value: "text-amber-950",
  },
  rose: {
    icon: "bg-rose-100 text-rose-700 ring-rose-200",
    glow: "bg-rose-100",
    value: "text-rose-950",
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
    <article className="overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_12px_34px_rgba(69,135,173,0.07)]">
      <header className="flex items-start gap-3 border-b border-slate-100 px-5 py-5 sm:px-6">
        <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset ${iconClassName}`}>
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className="text-base font-semibold tracking-tight text-slate-800">{title}</h2>
          <p className="mt-1 text-xs leading-5 text-slate-400">{description}</p>
        </div>
      </header>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-left">
          <thead>
            <tr className="bg-slate-50/80 text-xs font-medium text-slate-500">
              <th className="px-6 py-3.5 font-medium">{firstColumnLabel}</th>
              <th className="px-5 py-3.5 text-right font-medium">收入金额</th>
              <th className="px-5 py-3.5 text-right font-medium">开票金额</th>
              <th className="px-5 py-3.5 text-right font-medium">已开票数量</th>
              <th className="px-6 py-3.5 text-right font-medium">{finalColumnLabel}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-6 py-8 text-center text-sm text-slate-400">
                  {emptyMessage}
                </td>
              </tr>
            ) : data.map((item) => (
              <tr key={item.id || item.name} className="relative transition-colors hover:bg-sky-50/40">
                <td className="whitespace-nowrap px-6 py-4 text-sm font-medium text-slate-700">
                  {item.detailUrl ? (
                    <Link
                      to={item.detailUrl}
                      className="text-inherit no-underline after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-sky-600"
                    >
                      {item.name}
                    </Link>
                  ) : item.name}
                </td>
                <td className="whitespace-nowrap px-5 py-4 text-right text-sm tabular-nums text-slate-600">
                  {formatAmount(item.incomeAmount)}
                </td>
                <td className="whitespace-nowrap px-5 py-4 text-right text-sm tabular-nums text-slate-600">
                  {formatAmount(item.invoicedAmount)}
                </td>
                <td className="whitespace-nowrap px-5 py-4 text-right text-sm tabular-nums text-slate-600">
                  {formatCount(item.invoicedCount)} 笔
                </td>
                <td className="whitespace-nowrap px-6 py-4 text-right text-sm font-semibold tabular-nums text-sky-700">
                  {formatAmount(item.availableAmount)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-sky-100 bg-sky-50/60">
              <td className="px-6 py-4 text-sm font-semibold text-slate-700">合计</td>
              <td className="whitespace-nowrap px-5 py-4 text-right text-sm font-semibold tabular-nums text-slate-700">
                {formatAmount(totals.incomeAmount)}
              </td>
              <td className="whitespace-nowrap px-5 py-4 text-right text-sm font-semibold tabular-nums text-slate-700">
                {formatAmount(totals.invoicedAmount)}
              </td>
              <td className="whitespace-nowrap px-5 py-4 text-right text-sm font-semibold tabular-nums text-slate-700">
                {formatCount(totals.invoicedCount)} 笔
              </td>
              <td className="whitespace-nowrap px-6 py-4 text-right text-sm font-semibold tabular-nums text-sky-800">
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
  const publicPlatformData: InvoiceSummary[] = (publicPlatformSummaryQuery.data?.items || []).map((item) => ({
    id: item.platformId,
    detailUrl: item.name.trim() === "美团公益" ? `/dashboard/meituan?year=${selectedYear}` : undefined,
    name: item.name,
    incomeAmount: item.incomeAmount,
    invoicedAmount: item.invoicedAmount,
    invoicedCount: item.invoicedCount,
    availableAmount: item.availableAmount,
  }));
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
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 id="dashboard-title" className="text-2xl font-semibold tracking-tight text-slate-900">数据面板</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:justify-end sm:self-auto">
          <label className="flex h-8 items-center gap-2 rounded-full border border-sky-200 bg-white px-3 text-xs text-slate-600 shadow-sm">
            <CalendarDays className="size-3.5 text-sky-600" aria-hidden="true" />
            <span className="font-medium">统计年度</span>
            <span className="relative">
              <select
                className="cursor-pointer appearance-none bg-transparent py-1 pr-5 font-semibold text-sky-700 outline-none"
                value={selectedYear}
                onChange={(event) => setParams({ year: event.target.value }, { replace: true })}
              >
                {availableYears.map((year) => (
                  <option key={year} value={year}>{year} 年</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-0 top-1/2 size-3 -translate-y-1/2 text-sky-500" aria-hidden="true" />
            </span>
          </label>
        </div>
      </div>

      <section aria-label="票据数量">
        <div className="grid gap-4 md:grid-cols-3">
          {ticketMetrics.map((metric) => {
            const Icon = metric.icon;
            const styles = metricAccentStyles[metric.accent];
            const metricLabel = selectedYear !== currentYear
              ? metric.label.replace("今年", `${selectedYear}年`)
              : metric.label;
            return (
              <article
                key={metric.label}
                className="relative isolate overflow-hidden rounded-2xl border border-sky-100 bg-white px-5 py-5 shadow-[0_10px_30px_rgba(69,135,173,0.06)] sm:px-6"
              >
                <span
                  className={`absolute -right-8 -top-10 -z-10 size-32 rounded-full opacity-45 blur-2xl ${styles.glow}`}
                  aria-hidden="true"
                />
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-slate-500">{metricLabel}</p>
                    <p className={`mt-3 text-3xl font-semibold tracking-tight tabular-nums ${styles.value}`}>
                      {metric.value === undefined ? "—" : formatCount(metric.value)}
                      {metric.suffix ? (
                        <span className="ml-1.5 text-sm font-medium text-slate-400">{metric.suffix}</span>
                      ) : null}
                    </p>
                    {metric.description ? (
                      <p className={`mt-3 text-xs ${summaryMetricsQuery.error && metric.isReal ? "text-rose-500" : "text-slate-400"}`}>
                        {metric.description}
                      </p>
                    ) : null}
                  </div>
                  <span className={`flex size-11 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset ${styles.icon}`}>
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <div className="mt-6 space-y-6">
        <SummaryTable
          title="公益平台开票数据"
          description={publicPlatformDescription}
          firstColumnLabel="公益平台"
          finalColumnLabel="年度未开票差额"
          data={publicPlatformData}
          totals={publicPlatformSummaryQuery.data?.totals}
          emptyMessage={publicPlatformSummaryQuery.isLoading ? "正在加载公益平台统计..." : "暂无公益平台数据"}
          icon={HandHeart}
          iconClassName="bg-violet-50 text-violet-600 ring-violet-100"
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
          iconClassName="bg-emerald-50 text-emerald-600 ring-emerald-100"
        />
      </div>
    </section>
  );
}
