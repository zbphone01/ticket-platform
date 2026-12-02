import { useState } from "react";
import ListPagination from "../components/ListPagination";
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
  method: "流水开票" | "订单开票" | "美团统计开票";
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
  invoiceMethod: "bank_flow" | "order" | "meituan";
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
    className: "invoice-records-class-name",
  },
  waiting_recognition: {
    label: "等待认账",
    icon: Clock3,
    className: "status-pending-review",
  },
  matching: {
    label: "排队中",
    icon: Clock3,
    className: "invoice-records-class-name",
  },
  pending_confirmation: {
    label: "待确认",
    icon: ShieldQuestion,
    className: "invoice-order-confirmation-label",
  },
  pending_review: {
    label: "待审核",
    icon: ShieldCheck,
    className: "invoice-flow-confirmation-label-bg-emerald-50",
  },
  invoicing: {
    label: "开票中",
    icon: LoaderCircle,
    className: "invoice-records-class-name-bg-indigo-50",
  },
  invoice_success: {
    label: "开票成功",
    icon: CircleCheckBig,
    className: "invoice-records-class-name-bg-green-50",
  },
  match_failed: {
    label: "匹配失败",
    icon: AlertCircle,
    className: "invoice-flow-confirmation-label-bg-rose-50",
  },
  cancelled: {
    label: "已取消",
    icon: AlertCircle,
    className: "invoice-flow-confirmation-label-bg-slate-100",
  },
  red_flushed: {
    label: "已红冲",
    icon: RotateCcw,
    className: "invoice-flow-confirmation-label-bg-rose-50",
  },
};

function formatAmount(amount: number) {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: 2,
  }).format(amount);
}

function recordDestination(record: DisplayRecord) {
  if (record.status === "match_failed" && record.invoiceMethod === "order") return `/invoices/${record.id}/order-confirm`;
  if (record.status === "match_failed" || record.status === "waiting_recognition") return `/invoices/${record.id}/request-confirmation`;
  const meituan = record.invoiceMethod === "meituan";
  return record.status === "pending_confirmation"
    ? record.invoiceMethod === "order"
      ? `/invoices/${record.id}/order-confirm`
      : `/invoices/${record.id}/${meituan ? "meituan-confirm" : "confirm"}`
    : record.status === "pending_review"
      ? `/invoices/${record.id}/${meituan ? "meituan-review" : "review"}`
      : record.status === "invoice_success"
        ? `/invoices/${record.id}/success`
      : record.status === "red_flushed" && record.refundResultId
        ? `/refunds/results/${record.refundResultId}/review`
      : undefined;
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
        className={`ui-size-3-5-shrink-0 ${record.status === "invoicing" ? "ui-animate-spin" : ""}`}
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
          className={`ui-size-3-5-shrink-0 ${recheckPending ? "ui-animate-spin" : ""}`}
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
          className={`invoice-records-button ${config.className}`}
          title={recheckPending ? "正在启动认账复查" : "点击启动认账复查"}
        >
          {waitingContent}
        </button>
      );
    }
    return (
      <span
        className={`invoice-records-badge ${config.className}`}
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
          className={`ui-size-3-5-shrink-0 ${retryPending ? "ui-animate-spin" : ""}`}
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
          className={`invoice-records-button ${config.className}`}
          title={retryPending ? "正在重新进入查找队列" : "点击进行重试"}
        >
          {failedContent}
        </button>
      );
    }
    return (
      <span
        className={`invoice-records-badge ${config.className}`}
        title={config.label}
      >
        {failedContent}
      </span>
    );
  }


  return (
    <span
      className={`invoice-records-badge-inline-flex ${config.className}`}
      title={config.label}
    >
      {content}
    </span>
  );
}

export default function InvoiceRecordsPage() {
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const [page, setPage] = useState(1);
  const listQuery = trpc.invoice.list.useQuery({ page }, {
    refetchInterval: (query) => query.state.data?.items.some((record) =>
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
  const records: DisplayRecord[] = (listQuery.data?.items ?? []).map((record) => ({
    id: record.id,
    requestTime: record.submittedAt,
    source: record.source === "platform" ? "平台操作" : "人工开票",
    method: record.invoiceMethod === "meituan" ? "美团统计开票" : record.invoiceMethod === "order" ? "订单开票" : "流水开票",
    flowInfo: record.invoiceMethod !== "bank_flow" ? null : {
      bankName: record.bankName || "-",
      referenceNo: record.referenceNo || "-",
      accountName: record.selectedCounterpartyName || record.accountName || "-",
    },
    orderNo: record.invoiceMethod === "meituan" ? `美团统计开票文件${record.meituanOrderCount}条订单` : record.invoiceMethod === "order" ? record.orderNos.join("\n") || "-" : "-",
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
    <section className="page-horizontal-scroll" aria-label="开票记录">
      <div className="invoice-records-row">
        <Button asChild className="invoice-records-button-h-10">
          <Link to="/invoices/new">人工开票</Link>
        </Button>
        <Button asChild className="invoice-records-button-h-10">
          <Link to="/invoices/meituan">美团统计开票</Link>
        </Button>
      </div>



      {listQuery.error ? (
        <div className="invoice-records-container">
          开票记录加载失败：{listQuery.error.message}
        </div>
      ) : null}

      <div className="invoice-applicant-information-section">
        <table className="invoice-records-table business-list-table">
          <thead>
            <tr className="table-heading ui-border-b-border-sky-100">
              <th className="list-cell min-w-[50px]">ID</th>
              <th className="list-cell min-w-[50px]">请求时间</th>
              <th className="list-cell min-w-[50px]">开票来源</th>
              <th className="list-cell min-w-[50px]">开票方式</th>
              <th className="list-cell min-w-[120px]">流水号</th>
              <th className="list-cell min-w-[120px]">订单号</th>
              <th className="invoice-records-th min-w-[100px]">开票金额</th>
              <th className="list-cell min-w-[120px]">开票信息</th>
              <th className="invoice-records-th-px-5 min-w-[100px]">状态</th>
            </tr>
          </thead>
          <tbody className="ui-divide-y-divide-slate-100">
            {records.map((record, index) => {
              const destination = recordDestination(record);
              return (
              <tr
                key={`${record.id}-${index}`}
                className="invoice-records-tr"
              >
                <td className="table-cell-id summary-number-cell">
                  {destination ? (
                    <Link to={destination} aria-label={`查看开票记录 ${record.id} 的${statusStyles[record.status].label}详情`}
                      className="ui-after-absolute-after-inset-0">{record.id}</Link>
                  ) : record.id}
                </td>
                <td className="invoice-records-td-px-5 tabular-nums">
                  <span className="block whitespace-pre">{record.requestTime.replace(/^(\d{4}-\d{2}-\d{2})[ T]/, "$1\n")}</span>
                </td>
                <td className="invoice-records-td-px-5">{record.source}</td>
                <td className="invoice-records-td-px-5">{record.method}</td>
                <td className="invoice-records-td-px-5">
                  {record.flowInfo ? (
                    <div className="ui-space-y-1-leading-5">
                      <p>{record.flowInfo.bankName}</p>
                      <p className="ui-font-mono">{record.flowInfo.referenceNo}</p>
                      <p>{record.flowInfo.accountName}</p>
                    </div>
                  ) : "-"}
                </td>
                <td className="invoice-records-td-px-5">
                  <span className="invoice-records-label">{record.orderNo}</span>
                </td>
                <td className="table-value summary-number-cell">
                  {record.amountMode === "unspecified"
                    ? "-"
                    : record.amountMode === "full_available" && record.amount <= 0
                    ? "到账可开票全额"
                    : formatAmount(record.amount)}
                </td>
                <td className="list-cell">
                  <p className="ui-font-medium-text-slate-700">{record.title}</p>
                  <p className="help-text ui-mt-1-font-mono">{record.taxNo}</p>
                </td>
                <td className="invoice-records-th-px-5">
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
                  {record.status === "waiting_recognition"
                    && recognitionRecheckMutation.error
                    && recognitionRecheckMutation.variables?.requestId === record.id ? (
                      <p className="invoice-records-p">
                        {recognitionRecheckMutation.error.message}
                      </p>
                    ) : null}
                  {record.status === "match_failed"
                    && retryMutation.error
                    && retryMutation.variables?.requestId === record.id ? (
                      <p className="invoice-records-p">
                        {retryMutation.error.message}
                      </p>
                    ) : null}
                </td>
              </tr>
              );
            })}
            {!listQuery.isLoading && records.length === 0 ? (
              <tr>
                <td colSpan={9} className="invoice-records-td-px-5-py-14">
                  暂无开票申请
                </td>
              </tr>
            ) : null}
            {listQuery.isLoading && records.length === 0 ? (
              <tr>
                <td colSpan={9} className="invoice-records-td-px-5-py-14">
                  正在加载开票记录...
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <ListPagination page={page} total={listQuery.data?.total} loading={listQuery.isLoading} onPageChange={setPage} />
    </section>
  );
}
