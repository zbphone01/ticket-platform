import {
  AlertCircle,
  CircleCheckBig,
  Clock3,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  ShieldQuestion,
} from "lucide-react";
import { useRef } from "react";
import { Link } from "react-router";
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
  | "cancelled"
  | "red_flushed";

type DisplayRecord = {
  id: number;
  requestTime: string;
  source: string;
  method: "流水开票" | "订单开票";
  flowInfo: {
    bankName: string;
    referenceNo: string;
    accountName: string;
  } | null;
  orderNo: string;
  amount: number;
  title: string;
  taxNo: string;
  status: InvoiceStatus;
  amountMode: "specified" | "full_available" | "unspecified";
  applicantId: number;
  invoiceMethod: "bank_flow" | "order";
  refundResultId: number | null;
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
    label: "排队中",
    icon: Clock3,
    className: "bg-slate-100 text-slate-600 ring-slate-200",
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
  red_flushed: {
    label: "已红冲",
    icon: RotateCcw,
    className: "bg-rose-50 text-rose-700 ring-rose-200",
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
  canRecheckRecognition,
  recheckPending,
  onRecheckRecognition,
  canRetryMatch,
  retryPending,
  onRetryMatch,
}: {
  record: DisplayRecord;
  canRecheckRecognition: boolean;
  recheckPending: boolean;
  onRecheckRecognition: () => void;
  canRetryMatch: boolean;
  retryPending: boolean;
  onRetryMatch: () => void;
}) {
  const config = statusStyles[record.status];
  const Icon = config.icon;
  const content = (
    <>
      <Icon
        className={`size-3.5 shrink-0 ${record.status === "invoicing" ? "animate-spin" : ""}`}
        aria-hidden="true"
      />
      {config.label}
    </>
  );
  if (record.status === "waiting_recognition") {
    const RecognitionIcon = recheckPending ? LoaderCircle : RefreshCw;
    const waitingContent = (
      <>
        <RecognitionIcon
          className={`size-3.5 shrink-0 ${recheckPending ? "animate-spin" : ""}`}
          aria-hidden="true"
        />
        {recheckPending ? "启动复查中" : config.label}
      </>
    );
    if (canRecheckRecognition) {
      return (
        <button
          type="button"
          aria-label={recheckPending ? "正在启动认账复查" : "等待认账，点击启动认账复查"}
          disabled={recheckPending}
          onClick={onRecheckRecognition}
          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-70 ${config.className}`}
          title={recheckPending ? "正在启动认账复查" : "点击启动认账复查"}
        >
          {waitingContent}
        </button>
      );
    }
    return (
      <span
        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${config.className}`}
        title="等待申请人手动复查"
      >
        {waitingContent}
      </span>
    );
  }

  if (record.status === "match_failed") {
    const RetryIcon = retryPending ? LoaderCircle : AlertCircle;
    const failedContent = (
      <>
        <RetryIcon
          className={`size-3.5 shrink-0 ${retryPending ? "animate-spin" : ""}`}
          aria-hidden="true"
        />
        {retryPending ? "重新入队中" : config.label}
      </>
    );
    if (canRetryMatch) {
      return (
        <button
          type="button"
          aria-label={retryPending ? "正在重新进入查找队列" : "匹配失败，点击进行重试"}
          disabled={retryPending}
          onClick={onRetryMatch}
          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-70 ${config.className}`}
          title={retryPending ? "正在重新进入查找队列" : "点击进行重试"}
        >
          {failedContent}
        </button>
      );
    }
    return (
      <span
        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${config.className}`}
        title={config.label}
      >
        {failedContent}
      </span>
    );
  }

  const to = record.status === "pending_confirmation"
    ? record.invoiceMethod === "order"
      ? `/invoices/${record.id}/order-confirm`
      : `/invoices/${record.id}/confirm`
    : record.status === "pending_review"
      ? `/invoices/${record.id}/review`
      : record.status === "invoice_success"
        ? `/invoices/${record.id}/success`
      : record.status === "red_flushed" && record.refundResultId
        ? `/refunds/results/${record.refundResultId}/review`
      : undefined;
  const destinationLabel = record.status === "pending_confirmation"
    ? "确认页"
    : record.status === "invoice_success"
      ? "开票成功页"
    : record.status === "red_flushed"
      ? "红冲详情页"
      : "审核页";

  if (to) {
    return (
      <Link
        aria-label={`${config.label}，点击进入${destinationLabel}`}
        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${config.className}`}
        title={config.label}
        to={to}
      >
        {content}
      </Link>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${config.className}`}
      title={config.label}
    >
      {content}
    </span>
  );
}

export default function InvoiceRecordsPage() {
  const meituanDialog = useRef<HTMLDialogElement>(null);
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const listQuery = trpc.invoice.list.useQuery(undefined, {
    refetchInterval: (query) => query.state.data?.some((record) =>
      ["queued", "matching"].includes(record.status),
    ) ? 3_000 : false,
  });
  const recognitionRecheckMutation = trpc.invoice.recheckRecognition.useMutation({
    onSuccess: async (_, variables) => {
      await Promise.all([
        utils.invoice.list.invalidate(),
        utils.invoice.detail.invalidate({ id: variables.requestId }),
      ]);
    },
  });
  const retryMutation = trpc.invoice.retryMatch.useMutation({
    onSuccess: async (_, variables) => {
      await Promise.all([
        utils.invoice.list.invalidate(),
        utils.invoice.detail.invalidate({ id: variables.requestId }),
      ]);
    },
  });
  const records: DisplayRecord[] = (listQuery.data ?? []).map((record) => ({
    id: record.id,
    requestTime: record.submittedAt,
    source: "人工开票",
    method: record.invoiceMethod === "order" ? "订单开票" : "流水开票",
    flowInfo: record.invoiceMethod === "order" ? null : {
      bankName: record.bankName || "-",
      referenceNo: record.referenceNo || "-",
      accountName: record.selectedCounterpartyName || record.accountName || "-",
    },
    orderNo: record.invoiceMethod === "order" ? record.orderNos.join("\n") || "-" : "-",
    amount: record.status === "invoice_success" && record.invoiceAmount > 0
      ? record.invoiceAmount
      : record.requestedAmount,
    amountMode: record.amountMode,
    title: record.title || "-",
    taxNo: record.taxNo || "-",
    status: record.refundResultId ? "red_flushed" : record.status,
    applicantId: record.applicantId,
    invoiceMethod: record.invoiceMethod,
    refundResultId: record.refundResultId,
  }));

  return (
    <section aria-label="开票记录">
      <div className="mb-4 flex flex-wrap justify-start gap-3">
        <Button asChild className="h-10 rounded-lg bg-sky-600 px-4 text-white shadow-sm hover:bg-sky-700">
          <Link to="/invoices/new">人工开票</Link>
        </Button>
        <Button type="button" variant="outline" className="h-10 rounded-lg" aria-haspopup="dialog" onClick={() => meituanDialog.current?.showModal()}>
          美团统计开票
        </Button>
      </div>

      <dialog
        ref={meituanDialog}
        aria-labelledby="meituan-invoice-title"
        onClose={(event) => event.currentTarget.querySelector("form")?.reset()}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-sky-100 bg-white p-5 shadow-2xl backdrop:bg-slate-950/35"
      >
        <h2 id="meituan-invoice-title" className="text-lg font-semibold text-slate-900">美团统计开票</h2>
        <form method="dialog" className="mt-4 space-y-5">
          <label className="block text-sm font-medium text-slate-700">
            选择美团统计文件
            <input type="file" className="mt-2 block w-full rounded-lg border border-slate-200 p-2 text-sm file:mr-3 file:rounded-md file:bg-sky-50 file:px-3 file:py-1 file:text-sky-800" />
          </label>
          <div className="flex justify-end">
            <Button type="submit" variant="outline">关闭</Button>
          </div>
        </form>
      </dialog>

      {listQuery.error ? (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          开票记录加载失败：{listQuery.error.message}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_10px_30px_rgba(69,135,173,0.06)]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1380px] border-collapse text-left">
            <thead>
              <tr className="border-b border-sky-100 bg-sky-50/70 text-xs font-semibold text-slate-500">
                <th className="px-5 py-4">ID</th>
                <th className="px-5 py-4">请求时间</th>
                <th className="px-5 py-4">开票来源</th>
                <th className="px-5 py-4">开票方式</th>
                <th className="px-5 py-4">流水号</th>
                <th className="px-5 py-4">订单号</th>
                <th className="px-5 py-4 text-right">开票金额</th>
                <th className="px-5 py-4">开票信息</th>
                <th className="px-5 py-4 text-center">状态</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {records.map((record, index) => (
                <tr
                  key={`${record.id}-${index}`}
                  className="text-sm text-slate-600 transition-colors hover:bg-sky-50/40"
                >
                  <td className="whitespace-nowrap px-5 py-4 font-mono text-xs text-slate-500">{record.id}</td>
                  <td className="whitespace-nowrap px-5 py-4 text-xs tabular-nums text-slate-500">
                    {record.requestTime}
                  </td>
                  <td className="whitespace-nowrap px-5 py-4">{record.source}</td>
                  <td className="whitespace-nowrap px-5 py-4">{record.method}</td>
                  <td className="px-5 py-4 text-xs text-slate-500">
                    {record.flowInfo ? (
                      <div className="space-y-1 leading-5">
                        <p>{record.flowInfo.bankName}</p>
                        <p className="font-mono">{record.flowInfo.referenceNo}</p>
                        <p>{record.flowInfo.accountName}</p>
                      </div>
                    ) : "-"}
                  </td>
                  <td className="px-5 py-4 text-xs text-slate-500">
                    <span className="block whitespace-pre-line leading-5">{record.orderNo}</span>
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
                  <td className="px-5 py-4 text-center">
                    <StatusBadge
                      record={record}
                      canRecheckRecognition={record.applicantId === user?.id}
                      recheckPending={recognitionRecheckMutation.isPending
                        && recognitionRecheckMutation.variables?.requestId === record.id}
                      onRecheckRecognition={() => recognitionRecheckMutation.mutate({ requestId: record.id })}
                      canRetryMatch={record.applicantId === user?.id}
                      retryPending={retryMutation.isPending
                        && retryMutation.variables?.requestId === record.id}
                      onRetryMatch={() => retryMutation.mutate({ requestId: record.id })}
                    />
                    {record.status === "waiting_recognition" ? (
                      <Link
                        to={`/invoices/${record.id}/request-confirmation`}
                        className="mx-auto mt-2 block w-fit text-xs font-medium text-sky-700 hover:text-sky-800"
                      >
                        查看详情
                      </Link>
                    ) : null}
                    {record.status === "match_failed" && record.invoiceMethod === "order" ? (
                      <Link
                        to={`/invoices/${record.id}/order-confirm`}
                        className="mx-auto mt-2 block w-fit text-xs font-medium text-sky-700 hover:text-sky-800"
                      >
                        查看详情
                      </Link>
                    ) : null}
                    {record.status === "waiting_recognition"
                      && recognitionRecheckMutation.error
                      && recognitionRecheckMutation.variables?.requestId === record.id ? (
                        <p className="mx-auto mt-2 max-w-64 text-xs leading-5 text-rose-600">
                          {recognitionRecheckMutation.error.message}
                        </p>
                      ) : null}
                    {record.status === "match_failed"
                      && retryMutation.error
                      && retryMutation.variables?.requestId === record.id ? (
                        <p className="mx-auto mt-2 max-w-64 text-xs leading-5 text-rose-600">
                          {retryMutation.error.message}
                        </p>
                      ) : null}
                  </td>
                </tr>
              ))}
              {!listQuery.isLoading && records.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-14 text-center text-sm text-slate-400">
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
