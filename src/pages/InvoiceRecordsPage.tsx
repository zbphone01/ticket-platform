import {
  AlertCircle,
  CircleCheckBig,
  Clock3,
  LoaderCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShieldQuestion,
} from "lucide-react";
import { Link, useLocation } from "react-router";
import type { InvoicePreviewData } from "../components/InvoicePreviewModal";
import { Button } from "../components/ui/button";
import { useAuth } from "../hooks/useAuth";
import { trpc } from "../providers/trpc";

type InvoiceStatus =
  | "queued"
  | "waiting_recognition"
  | "matching"
  | "pending_confirmation"
  | "pending_review"
  | "invoicing"
  | "invoice_success"
  | "match_failed"
  | "cancelled";

export type InvoicePreviewRecord = {
  id: number;
  requestTime: string;
  source: string;
  method: "流水开票" | "订单开票";
  bank: string;
  referenceNo: string;
  orderNo: string;
  amount: number;
  title: string;
  taxNo: string;
  status: InvoiceStatus;
  invoicePreview?: InvoicePreviewData;
};

type DisplayRecord = InvoicePreviewRecord & {
  amountMode?: "specified" | "full_available" | "unspecified";
  accountName?: string;
  failureMessage?: string | null;
  applicantId?: number;
  isReal?: boolean;
};

const statusStyles: Record<InvoiceStatus, {
  label: string;
  icon: typeof Clock3;
  className: string;
}> = {
  queued: {
    label: "排队中",
    icon: Clock3,
    className: "bg-slate-100 text-slate-600 ring-slate-200",
  },
  waiting_recognition: {
    label: "等待认账",
    icon: Clock3,
    className: "bg-amber-50 text-amber-700 ring-amber-200",
  },
  matching: {
    label: "匹配中",
    icon: LoaderCircle,
    className: "bg-sky-50 text-sky-700 ring-sky-200",
  },
  pending_confirmation: {
    label: "待确认",
    icon: ShieldQuestion,
    className: "bg-violet-50 text-violet-700 ring-violet-200",
  },
  pending_review: {
    label: "待审核",
    icon: ShieldCheck,
    className: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  },
  invoicing: {
    label: "开票中",
    icon: LoaderCircle,
    className: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  },
  invoice_success: {
    label: "开票成功",
    icon: CircleCheckBig,
    className: "bg-green-50 text-green-700 ring-green-200",
  },
  match_failed: {
    label: "匹配失败",
    icon: AlertCircle,
    className: "bg-rose-50 text-rose-700 ring-rose-200",
  },
  cancelled: {
    label: "已取消",
    icon: AlertCircle,
    className: "bg-slate-100 text-slate-500 ring-slate-200",
  },
};

function formatAmount(amount: number) {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: 2,
  }).format(amount);
}

function StatusBadge({
  record,
}: {
  record: DisplayRecord;
}) {
  const config = statusStyles[record.status];
  const Icon = config.icon;
  const content = (
    <>
      <Icon
        className={`size-3.5 ${record.status === "matching" || record.status === "invoicing" ? "animate-spin" : ""}`}
        aria-hidden="true"
      />
      {config.label}
    </>
  );
  const to = record.status === "waiting_recognition"
    ? `/invoices/${record.id}/request-confirmation`
    : record.status === "pending_confirmation"
      ? `/invoices/${record.id}/confirm`
      : record.status === "pending_review"
        ? `/invoices/${record.id}/review`
        : undefined;
  const destinationLabel = record.status === "waiting_recognition"
    ? "请求确认页"
    : record.status === "pending_confirmation"
      ? "确认页"
      : "审核页";

  if (to && record.isReal) {
    return (
      <Link
        aria-label={`${config.label}，点击进入${destinationLabel}`}
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${config.className}`}
        title={config.label}
        to={to}
      >
        {content}
      </Link>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${config.className}`}
      title={config.label}
    >
      {content}
    </span>
  );
}

export default function InvoiceRecordsPage() {
  const location = useLocation();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const listQuery = trpc.invoice.list.useQuery(undefined, {
    refetchInterval: (query) => query.state.data?.some((record) =>
      ["queued", "matching", "waiting_recognition"].includes(record.status),
    ) ? 3_000 : false,
  });
  const retryMutation = trpc.invoice.retryMatch.useMutation({
    onSuccess: () => utils.invoice.list.invalidate(),
  });
  const state = location.state as {
    submittedRecord?: InvoicePreviewRecord;
  } | null;

  const realRecords: DisplayRecord[] = (listQuery.data ?? []).map((record) => ({
    id: record.id,
    requestTime: record.submittedAt,
    source: "人工开票",
    method: "流水开票",
    bank: record.bankName || "-",
    referenceNo: record.referenceNo || "-",
    orderNo: "-",
    amount: record.status === "invoice_success" && record.invoiceAmount > 0
      ? record.invoiceAmount
      : record.requestedAmount,
    amountMode: record.amountMode,
    title: record.title || "-",
    taxNo: record.taxNo || "-",
    status: record.status,
    accountName: record.accountName || record.selectedCounterpartyName || "-",
    failureMessage: record.failureMessage,
    applicantId: record.applicantId,
    isReal: true,
  }));
  const records = state?.submittedRecord
    ? [state.submittedRecord as DisplayRecord, ...realRecords]
    : realRecords;

  return (
    <section aria-label="开票记录">
      <div className="mb-4 flex justify-end">
        <Button asChild className="h-10 rounded-lg bg-sky-600 px-4 text-white shadow-sm hover:bg-sky-700">
          <Link to="/invoices/new">
            <Plus className="size-4" aria-hidden="true" />
            人工开票
          </Link>
        </Button>
      </div>

      {state?.submittedRecord ? (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
          <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
          订单开票仍为页面演示记录，刷新后不会保留。
        </div>
      ) : null}

      {listQuery.error ? (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          开票记录加载失败：{listQuery.error.message}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_10px_30px_rgba(69,135,173,0.06)]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1520px] border-collapse text-left">
            <thead>
              <tr className="border-b border-sky-100 bg-sky-50/70 text-xs font-semibold text-slate-500">
                <th className="px-5 py-4">ID</th>
                <th className="px-5 py-4">请求时间</th>
                <th className="px-5 py-4">开票来源</th>
                <th className="px-5 py-4">开票方式</th>
                <th className="px-5 py-4">银行</th>
                <th className="px-5 py-4">流水号</th>
                <th className="px-5 py-4">到账户名/订单号</th>
                <th className="px-5 py-4 text-right">开票金额</th>
                <th className="px-5 py-4">开票信息</th>
                <th className="px-5 py-4">状态</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {records.map((record, index) => (
                <tr
                  key={`${record.isReal ? "real" : "preview"}-${record.id}-${index}`}
                  className="text-sm text-slate-600 transition-colors hover:bg-sky-50/40"
                >
                  <td className="whitespace-nowrap px-5 py-4 font-mono text-xs text-slate-500">{record.id}</td>
                  <td className="whitespace-nowrap px-5 py-4 text-xs tabular-nums text-slate-500">
                    {record.requestTime}
                  </td>
                  <td className="whitespace-nowrap px-5 py-4">{record.source}</td>
                  <td className="whitespace-nowrap px-5 py-4">{record.method}</td>
                  <td className="whitespace-nowrap px-5 py-4">{record.bank}</td>
                  <td className="px-5 py-4 font-mono text-xs text-slate-500">{record.referenceNo}</td>
                  <td className="px-5 py-4 text-xs text-slate-500">
                    <span className="block whitespace-pre-line leading-5">
                      {record.method === "流水开票" ? record.accountName || "-" : record.orderNo}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-5 py-4 text-right font-semibold tabular-nums text-slate-800">
                    {record.amountMode === "unspecified"
                      ? "-"
                      : record.amountMode === "full_available" && record.amount <= 0
                      ? "到账可开票全额"
                      : formatAmount(record.amount)}
                  </td>
                  <td className="px-5 py-4">
                    <p className="font-medium text-slate-700">{record.title}</p>
                    <p className="mt-1 font-mono text-xs text-slate-400">{record.taxNo}</p>
                  </td>
                  <td className="px-5 py-4">
                    <StatusBadge record={record} />
                    {record.isReal
                      && record.applicantId === user?.id
                      && record.status === "match_failed" ? (
                        <button
                          type="button"
                          disabled={retryMutation.isPending}
                          onClick={() => retryMutation.mutate({ requestId: record.id })}
                          className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-800 disabled:opacity-50"
                        >
                          <RefreshCw className="size-3" aria-hidden="true" />
                          重新匹配
                        </button>
                      ) : null}
                  </td>
                </tr>
              ))}
              {!listQuery.isLoading && records.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-5 py-14 text-center text-sm text-slate-400">
                    暂无开票申请
                  </td>
                </tr>
              ) : null}
              {listQuery.isLoading && records.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-5 py-14 text-center text-sm text-slate-400">
                    正在加载开票记录...
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
