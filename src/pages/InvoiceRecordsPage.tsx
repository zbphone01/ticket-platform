import { useRef, useState } from "react";
import { InvoiceConfirmationDialog } from "../components/InvoiceConfirmationDialog";
import ListPagination from "../components/ListPagination";
import InvoiceStatusBadge, { CannotInvoiceBadge, getInvoiceStatusLabel, type InvoiceStatus } from "../components/InvoiceStatusBadge";
import { Link } from "react-router";
import { Button } from "../components/ui/button";
import { useAuth } from "../hooks/useAuth";
import { trpc } from "../providers/trpc";

type DisplayRecord = {
  id: number;
  requestTime: string;
  source: string;
  method: "流水开票" | "订单开票" | "美团统计开票" | "字节统计开票" | "公益宝贝统计开票";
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
  failureMessage: string | null;
  amountMode: "specified" | "full_available" | "unspecified";
  applicantId: number;
  invoiceMethod: "bank_flow" | "order" | "meituan" | "bytedance" | "gongyi_baobei";
  refundResultId: number | null;
};

function formatAmount(amount: number) {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: 2,
  }).format(amount);
}

function recordDestination(record: DisplayRecord) {
  if (record.status === "match_failed") return undefined;
  if (record.status === "waiting_recognition") return `/invoices/${record.id}/request-confirmation`;
  if (record.invoiceMethod === "gongyi_baobei" && record.status === "pending_confirmation") return `/invoices/${record.id}/gongyi-baobei-confirm`;
  if (record.invoiceMethod === "bytedance" && record.status === "pending_confirmation") {
    return `/invoices/${record.id}/bytedance-confirm`;
  }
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

function InvoiceRecordStatus({
  record,
  canRecheckRecognition,
  recheckPending,
  onRecheckRecognition,
  canRetryMatch,
  retryPending,
  onRetryMatch,
  onRestartBytedance,
}: {
  record: DisplayRecord;
  canRecheckRecognition: boolean;
  recheckPending: boolean;
  onRecheckRecognition: () => void;
  canRetryMatch: boolean;
  retryPending: boolean;
  onRetryMatch: () => void;
  onRestartBytedance?: () => void;
}) {
  if (record.status === "cannot_invoice") {
    return <CannotInvoiceBadge reason={record.failureMessage || "暂无无法开票原因"} />;
  }

  if (record.status === "waiting_recognition") {
    return (
      <InvoiceStatusBadge
        status={record.status}
        title="等待申请人手动复查"
        action={canRecheckRecognition ? {
          onClick: onRecheckRecognition,
          pending: recheckPending,
          pendingLabel: "启动复查中",
          pendingDescription: "正在启动认账复查",
          title: "点击启动认账复查",
          ariaLabel: "等待认账，点击启动认账复查",
        } : undefined}
      />
    );
  }

  if (record.status === "match_failed" && canRetryMatch) {
    return (
      <InvoiceStatusBadge
        status={record.status}
        action={{
          onClick: onRetryMatch,
          pending: retryPending,
          pendingLabel: "重新入队中",
          pendingDescription: "正在重新进入查找队列",
          title: "点击进行重试",
          ariaLabel: "匹配失败，点击进行重试",
        }}
      />
    );
  }

  return (
    <InvoiceStatusBadge
      status={record.status}
      action={onRestartBytedance ? {
        onClick: onRestartBytedance,
        pending: retryPending,
        pendingLabel: "重启中",
        pendingDescription: "正在重启字节统计开票",
        title: "点击重启开票",
        ariaLabel: "已取消，点击重启开票",
      } : undefined}
    />
  );
}

export default function InvoiceRecordsPage() {
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const [page, setPage] = useState(1);
  const restartDialog = useRef<HTMLDialogElement>(null);
  const [restartRequestId, setRestartRequestId] = useState<number | null>(null);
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
    method: record.invoiceMethod === "gongyi_baobei" ? "公益宝贝统计开票" : record.invoiceMethod === "bytedance" ? "字节统计开票" : record.invoiceMethod === "meituan" ? "美团统计开票" : record.invoiceMethod === "order" ? "订单开票" : "流水开票",
    flowInfo: record.invoiceMethod !== "bank_flow" ? null : {
      bankName: record.bankName || "-",
      referenceNo: record.referenceNo || "-",
      accountName: record.selectedCounterpartyName || record.accountName || "-",
    },
    orderNo: record.invoiceMethod === "gongyi_baobei" && record.gongyiMainCount != null
      ? `公益宝贝统计开票文件${record.gongyiMainCount}条主订单`
      : record.invoiceMethod === "meituan" ? `美团统计开票文件${record.meituanOrderCount}条订单`
      : record.invoiceMethod === "order" ? record.orderNos.join("\n") || "-" : "-",
    amount: record.status === "invoice_success" && record.invoiceAmount > 0
      ? record.invoiceAmount
      : record.requestedAmount,
    amountMode: record.amountMode,
    title: record.title || "-",
    taxNo: record.taxNo || "-",
    status: record.refundResultId ? "red_flushed" : record.status,
    failureMessage: record.failureMessage,
    applicantId: record.applicantId,
    invoiceMethod: record.invoiceMethod,
    refundResultId: record.refundResultId,
  }));

  return (
    <section aria-label="开票记录">
      <div className="invoice-records-row">
        <Button asChild className="invoice-records-button-h-10">
          <Link to="/invoices/new">人工开票</Link>
        </Button>
        <Button asChild className="invoice-records-button-h-10">
          <Link to="/invoices/meituan">美团统计开票</Link>
        </Button>
        <Button asChild className="invoice-records-button-h-10">
          <Link to="/invoices/bytedance">字节统计开票</Link>
        </Button>
        <Button asChild className="invoice-records-button-h-10">
          <Link to="/invoices/gongyi-baobei">公益宝贝统计开票</Link>
        </Button>
      </div>



      {listQuery.error ? (
        <div className="invoice-records-container">
          开票记录加载失败：{listQuery.error.message}
        </div>
      ) : null}

      <div className="invoice-applicant-information-section">
        <table className="invoice-records-table">
          <thead>
            <tr className="table-heading ui-border-b-border-sky-100">
              <th className="list-cell min-w-[50px]">ID</th>
              <th className="list-cell min-w-[100px]">请求时间</th>
              <th className="list-cell min-w-[80px]">开票来源</th>
              <th className="list-cell min-w-[80px]">开票方式</th>
              <th className="list-cell min-w-[130px]">流水号</th>
              <th className="list-cell min-w-[130px]">订单号</th>
              <th className="invoice-records-th min-w-[130px]">开票金额</th>
              <th className="list-cell min-w-[130px]">开票信息</th>
              <th className="invoice-records-th-px-5 min-w-[138px]">状态</th>
            </tr>
          </thead>
          <tbody className="ui-divide-y-divide-slate-100">
            {records.map((record, index) => {
              const destination = recordDestination(record);
              const canRestartBytedance = record.invoiceMethod === "bytedance"
                && record.status === "cancelled" && record.applicantId === user?.id;
              return (
              <tr
                key={`${record.id}-${index}`}
                className="invoice-records-tr"
              >
                <td className="table-cell-id summary-number-cell">
                  {destination ? (
                    <Link to={destination} aria-label={`查看开票记录 ${record.id} 的${getInvoiceStatusLabel(record.status)}详情`}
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
                      <p><span className="invoice-records-selectable">{record.flowInfo.bankName}</span></p>
                      <p className="ui-font-mono"><span className="invoice-records-selectable">{record.flowInfo.referenceNo}</span></p>
                      <p><span className="invoice-records-selectable">{record.flowInfo.accountName}</span></p>
                    </div>
                  ) : "-"}
                </td>
                <td className="invoice-records-td-px-5">
                  <div className="invoice-records-label">
                    {record.orderNo === "-" ? "-" : <span className="invoice-records-selectable">{record.orderNo}</span>}
                  </div>
                </td>
                <td className="table-value summary-number-cell">
                  {record.amountMode === "unspecified"
                    ? "-"
                    : record.amountMode === "full_available" && record.amount <= 0
                    ? "到账可开票全额"
                    : formatAmount(record.amount)}
                </td>
                <td className="list-cell">
                  <p className="ui-font-medium-text-slate-700"><span className="invoice-records-selectable">{record.title}</span></p>
                  <p className="help-text ui-mt-1-font-mono"><span className="invoice-records-selectable">{record.taxNo}</span></p>
                </td>
                <td className="invoice-records-th-px-5">
                  <InvoiceRecordStatus
                    record={record}
                    canRecheckRecognition={record.applicantId === user?.id}
                    recheckPending={recognitionRecheckMutation.isPending
                      && recognitionRecheckMutation.variables?.requestId === record.id}
                    onRecheckRecognition={() => recognitionRecheckMutation.mutate({ requestId: record.id })}
                    canRetryMatch={record.applicantId === user?.id}
                    retryPending={retryMutation.isPending
                      && retryMutation.variables?.requestId === record.id}
                    onRetryMatch={() => retryMutation.mutate({ requestId: record.id })}
                    onRestartBytedance={canRestartBytedance ? () => {
                      setRestartRequestId(record.id);
                      restartDialog.current?.showModal();
                    } : undefined}
                  />
                  {record.status === "waiting_recognition"
                    && recognitionRecheckMutation.error
                    && recognitionRecheckMutation.variables?.requestId === record.id ? (
                      <p className="invoice-records-p">
                        {recognitionRecheckMutation.error.message}
                      </p>
                    ) : null}
                  {(record.status === "match_failed" || canRestartBytedance)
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
      <InvoiceConfirmationDialog
        dialogRef={restartDialog}
        action="submit"
        busy={retryMutation.isPending}
        title="是否重启开票？"
        confirmLabel="重启"
        onConfirm={() => {
          if (restartRequestId === null) return;
          retryMutation.mutate({ requestId: restartRequestId, restartBytedance: true });
        }}
      />
    </section>
  );
}
