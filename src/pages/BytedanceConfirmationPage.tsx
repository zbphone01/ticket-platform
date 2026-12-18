import { ArrowLeft } from "lucide-react";
import { useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { BytedanceInvoiceDetails } from "../components/BytedanceInvoiceDetails";
import { InvoiceConfirmationActions } from "../components/InvoiceConfirmationActions";
import { InvoiceConfirmationDialog } from "../components/InvoiceConfirmationDialog";
import InvoiceStatusBadge from "../components/InvoiceStatusBadge";
import { Button } from "../components/ui/button";
import { useAuth } from "../hooks/useAuth";
import { trpc } from "../providers/trpc";

export default function BytedanceConfirmationPage({ gongyi = false }: { gongyi?: boolean }) {
  const requestId = Number(useParams().invoiceId);
  const { user } = useAuth();
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const submitDialog = useRef<HTMLDialogElement>(null);
  const cancelDialog = useRef<HTMLDialogElement>(null);
  const [eligibleTab, setEligibleTab] = useState(true);
  const valid = Number.isSafeInteger(requestId) && requestId > 0;
  const detail = trpc.invoice.detail.useQuery({ id: requestId }, {
    enabled: valid, refetchInterval: query => ["queued", "matching"].includes(query.state.data?.status ?? "") ? 3000 : false,
  });
  async function returnToInvoiceRecords() {
    navigate("/invoices", { replace: true });
    await Promise.all([utils.invoice.list.invalidate(), utils.invoice.detail.invalidate({ id: requestId })]);
  }
  const submit = trpc.invoice.submitBytedance.useMutation({
    onSuccess: async () => {
      submitDialog.current?.close();
      await returnToInvoiceRecords();
    },
    onError: () => {
      submitDialog.current?.close();
      return utils.invoice.detail.invalidate({ id: requestId });
    },
  });
  const cancel = trpc.invoice.cancelRequest.useMutation({ onSuccess: returnToInvoiceRecords });
  if (!valid) return <Navigate to="/invoices" replace />;
  if (detail.isLoading) return <p className="feedback-loading">正在加载订单明细…</p>;
  const invoice = detail.data;
  const title = gongyi ? "公益宝贝统计开票" : "字节统计开票";
  if (detail.error || !invoice || (invoice.invoiceMethod !== "bytedance" && invoice.invoiceMethod !== "gongyi_baobei") || gongyi !== (invoice.invoiceMethod === "gongyi_baobei")) return <p className="feedback-error">{detail.error?.message || title + "任务不存在"}</p>;
  if (invoice.status === "queued" || invoice.status === "matching") return <p className="feedback-loading">{submit.error?.message || "正在核对订单，请稍候…"}</p>;
  if (invoice.status === "pending_review") return <Navigate to={`/invoices/${requestId}/review`} replace />;
  if (invoice.status !== "pending_confirmation") return <Navigate to="/invoices" replace />;

  const candidates = new Map<string, typeof invoice.candidates>();
  for (const candidate of invoice.candidates) {
    const group = candidates.get(candidate.inputOrderNo) ?? [];
    group.push(candidate);
    candidates.set(candidate.inputOrderNo, group);
  }
  const lines = (gongyi ? invoice.gongyiLines : invoice.bytedanceDonations).map(line => {
    const matches = candidates.get(line.donationNo) ?? [];
    const match = matches.length === 1 ? matches[0] : undefined;
    const reason = matches.length > 1 ? "匹配到多条订单明细" : !match ? ("lookupReason" in line ? String(line.lookupReason || "无匹配订单") : "无匹配认账订单")
      : match.exclusionCode === "ORDER_ALREADY_INVOICED" ? "已开票" : match.exclusionMessage;
    return { ...line, match, reason, eligible: Boolean(match?.isEligible) };
  });
  const eligible = lines.filter(line => line.eligible);
  const visible = eligibleTab ? eligible : lines.filter(line => !line.eligible);
  const totalCents = eligible.reduce((sum, line) => sum + Math.round(Number(line.amount) * 100), 0);
  const submitAmount = (totalCents / 100).toLocaleString("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const owner = user?.id === invoice.applicantId;
  const busy = submit.isPending || cancel.isPending;
  return (
    <section className="ui-w-full">
      <header className="page-heading page-heading-spaced">
        <Button asChild variant="ghost" size="icon" className="page-back-button">
          <Link to="/invoices" aria-label="返回开票记录">
            <ArrowLeft className="icon-small" aria-hidden="true" />
          </Link>
        </Button>
        <div className="page-heading-title-row">
          <h1 className="page-title">{title}</h1>
          <InvoiceStatusBadge status={invoice.status} />
        </div>
      </header>
      <div className="meituan-review-row"><div className="meituan-review-row-flex">
        {[true, false].map(tab => <Button key={String(tab)} size="sm" variant={eligibleTab === tab ? "default" : "ghost"}
          aria-pressed={eligibleTab === tab} onClick={() => {
            if (eligibleTab === tab) return;
            setEligibleTab(tab);
          }}>
          {tab ? "可开票" : "不能开票"}（{tab ? eligible.length : lines.length - eligible.length}）
        </Button>)}
      </div></div>
      <BytedanceInvoiceDetails
        gongyi={gongyi}
        invoice={invoice}
        lines={visible}
        identifierLines={lines}
        key={requestId}
        category={eligibleTab ? "eligible" : "blocked"}
      />
      <div className="meituan-confirmation-footer">
        <InvoiceConfirmationActions
          confirmLabel="送审可开票"
          cancelLabel="取消开票"
          amount={`￥${submitAmount}`}
          confirming={submit.isPending}
          cancelling={cancel.isPending}
          disabled={!owner}
          confirmDisabled={!eligible.length}
          error={submit.error?.message || cancel.error?.message}
          onCancel={() => {
            submit.reset();
            cancelDialog.current?.showModal();
          }}
          onConfirm={() => {
            cancel.reset();
            submitDialog.current?.showModal();
          }}
        />
      </div>
      <InvoiceConfirmationDialog
        dialogRef={cancelDialog}
        action="cancel"
        busy={busy || !owner}
        title="确认取消开票？"
        dismissLabel="取消"
        onConfirm={() => cancel.mutate({ requestId })}
      />
      <InvoiceConfirmationDialog
        dialogRef={submitDialog}
        action="submit"
        busy={busy || !owner || !eligible.length}
        title={`确认送审可开票请求（${submitAmount}元）？`}
        progress={{ pending: submit.isPending, label: "开票处理中" }}
        onConfirm={() => submit.mutate({ requestId, snapshot: invoice.bytedanceSnapshot })}
      />
    </section>
  );
}
