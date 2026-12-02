import { InvoiceConfirmationActions } from "../components/InvoiceConfirmationActions";
import { useRef, useState } from "react";
import { ArrowLeft, Clock3, ShieldQuestion } from "lucide-react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { Button } from "../components/ui/button";
import { InvoiceReviewActions } from "../components/InvoiceReviewActions";
import { InvoiceApplicantInformation } from "../components/InvoiceApplicantInformation";
import ListPagination from "../components/ListPagination";
import { LIST_PAGE_SIZE } from "../lib/listPagination";
import { useAuth } from "../hooks/useAuth";
import { trpc } from "../providers/trpc";

export function MeituanConfirmationPage() { return <BatchPage review={false} />; }
export function MeituanReviewPage() { return <BatchPage review />; }

// 旧批次的原因快照只记录失败类型，没有当时的余额。
function displayReason(reason?: string) {
  if (reason?.startsWith("门店 ") && reason.endsWith("：该年度无记录")) return "没有该门店认账收入";
  if (reason?.startsWith("门店 ") && reason.endsWith("：可开票余额不足")) return "余额不足";
  return reason;
}

function BatchPage({ review }: { review: boolean }) {
  const requestId = Number(useParams().invoiceId);
  const navigate = useNavigate();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const [blocked, setBlocked] = useState(false);
  const [page, setPage] = useState(1);
  function selectCategory(nextBlocked: boolean) {
    if (nextBlocked === blocked) return;
    setBlocked(nextBlocked);
    setPage(1);
  }
  const confirmDialog = useRef<HTMLDialogElement>(null);
  const cancelDialog = useRef<HTMLDialogElement>(null);
  const valid = Number.isSafeInteger(requestId) && requestId > 0;
  const detail = trpc.invoice.detail.useQuery({ id: requestId }, { enabled: valid });
  const update = trpc.invoice.processMeituanRequest.useMutation({
    onSuccess: async ({ status }, { action }) => {
      if (action === "submit" && status === "pending_review") {
        navigate("/invoices", { replace: true });
      } else {
        const next = status === "invoice_success" ? "success"
          : status === "pending_confirmation" ? "meituan-confirm" : "";
        navigate(next ? `/invoices/${requestId}/${next}` : "/invoices", { replace: true });
      }
      await Promise.all([
        utils.invoice.detail.invalidate({ id: requestId }),
        utils.invoice.list.invalidate(),
        utils.dashboard.meituanMerchantSummary.invalidate(),
        ...(status === "invoice_success" ? [
          utils.dashboard.publicPlatformSummary.invalidate(),
          utils.dashboard.summaryMetrics.invalidate(),
        ] : []),
      ]);
    },
  });
  if (!valid) return <Navigate to="/invoices" replace />;
  if (detail.isLoading) return <p className="feedback-loading">正在加载美团开票请求…</p>;
  const invoice = detail.data;
  if (!invoice?.meituanLines || detail.error) return <p role="alert" className="feedback-error">美团开票请求加载失败</p>;
  const base = `/invoices/${requestId}`;
  if (invoice.status === "invoice_success") return <Navigate to={base + "/success"} replace />;
  if (invoice.status !== "pending_confirmation" && invoice.status !== "pending_review") return <Navigate to="/invoices" replace />;
  if (review !== (invoice.status === "pending_review")) return <Navigate to={base + (review ? "/meituan-confirm" : "/meituan-review")} replace />;
  const good = invoice.meituanLines.filter(line => !line.reason && !line.excluded);
  const bad = invoice.meituanLines.filter(line => line.reason || line.excluded);
  const showBlocked = !review && blocked;
  const lines = showBlocked ? bad : good;
  const pageLines = lines.slice((page - 1) * LIST_PAGE_SIZE, page * LIST_PAGE_SIZE);
  const eligibleAmount = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" }).format(
    good.reduce((cents, line) => cents + Math.round(Number(line.amount) * 100), 0) / 100,
  );
  const owner = user?.id === invoice.applicantId;
  const finance = user?.role === "finance" || user?.role === "admin";
  const act = (action: "submit" | "cancel" | "issue" | "reject") => update.mutate({ requestId, action });

  const BadgeIcon = review ? Clock3 : ShieldQuestion;
  return <section className="ui-w-full page-horizontal-scroll">
    <header className="page-heading page-heading-spaced">
      <Button asChild variant="ghost" size="icon" className="page-back-button"><Link to="/invoices" aria-label="返回开票记录"><ArrowLeft className="icon-small" aria-hidden="true" /></Link></Button>
      <div className="page-heading-title-row">
        <h1 className="page-title">美团统计开票</h1>
        <span className={`invoice-records-badge-inline-flex ${review ? "status-pending-review" : "invoice-order-confirmation-label"}`}><BadgeIcon className="ui-size-3-5-shrink-0" aria-hidden="true" />{review ? "待审核" : "待确认"}</span>
      </div>
    </header>
    {!review && <div className="meituan-review-row">
      <div className="meituan-review-row-flex">
        <Button size="sm" variant={blocked ? "ghost" : "default"} aria-pressed={!blocked} onClick={() => selectCategory(false)}>可开票（{good.length}）</Button>
        <Button size="sm" variant={blocked ? "default" : "ghost"} aria-pressed={blocked} onClick={() => selectCategory(true)}>不能开票（{bad.length}）</Button>
      </div>

    </div>}
    <section className="invoice-applicant-information-section">
      <div className="invoice-flow-confirmation-row-flex-flex-wrap">
        <div>
          <h2 className="section-title">发票请求明细</h2>
          <p className="invoice-applicant-information-p">以下明细为美团开票请求信息，开票不与订单明细对应</p>
        </div>
        <span className="invoice-review-badge-rounded-full">共 {lines.length} 条明细</span>
      </div>
      <div>
        <table className={`invoice-review-table business-list-table${showBlocked ? " [overflow-wrap:anywhere]" : ""}`}>
          <thead className="table-heading ui-border-b-border-slate-100">
            <tr>
              <th scope="col" className="table-cell min-w-[125px]">美团发票ID</th>
              <th scope="col" className="table-cell min-w-[80px]">门店ID</th>
              <th scope="col" className="table-cell min-w-[125px]">捐款人/单位</th>
              <th scope="col" className="invoice-review-th min-w-[100px]">开票金额</th>
              <th scope="col" className="table-cell min-w-[125px]">纳税人识别号</th>
              <th scope="col" className="table-cell min-w-[125px]">项目</th>
              <th scope="col" className="table-cell min-w-[80px]">状态</th>
            </tr>
          </thead>
          <tbody className="ui-divide-y-divide-slate-100">
            {pageLines.map(line => (
              <tr key={line.invoiceId} className="ui-text-slate-600">
                <td className="table-cell-id table-cell whitespace-normal [overflow-wrap:anywhere]">{line.invoiceId}</td>
                <td className="table-cell-id table-cell whitespace-pre-line">{line.storeIds.join("\n") || "—"}</td>
                <td className="table-name table-cell">{line.donor || "—"}</td>
                <td className="table-value table-cell">{line.amount}</td>
                <td className="table-cell-id table-cell whitespace-normal [overflow-wrap:anywhere]">{line.taxNo || "—"}</td>
                <td className="table-cell">{line.project || "—"}</td>
                <td className="table-cell text-xs">{displayReason(line.reason) || (review ? "待审核" : "可开票")}</td>
              </tr>
            ))}
            {!lines.length && <tr><td colSpan={7} className="meituan-review-td">暂无此类开票请求</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
    <ListPagination page={page} total={lines.length} loading={false} onPageChange={setPage} />
    {review && (
      <section className="invoice-flow-confirmation-section">
        <div className="invoice-applicant-information-container">
          <h2 className="section-title">公益平台归属</h2>
          <p className="invoice-applicant-information-p">确认开票后，实际开票金额计入美团公益。</p>
        </div>
        <div className="invoice-review-container">
          <div className="invoice-review-row">
            <p className="table-name">美团公益</p>
            <span className="invoice-review-label">{eligibleAmount}</span>
          </div>
        </div>
      </section>
    )}
    {!review && (
      <InvoiceConfirmationActions
        description="本次可开票金额"
        amount={eligibleAmount}
        confirmLabel="对可开票进行开票"
        cancelLabel="取消开票"
        confirming={update.isPending && update.variables.action === "submit"}
        cancelling={update.isPending && update.variables.action === "cancel"}
        disabled={!owner}
        confirmDisabled={!good.length}
        error={update.error?.message}
        onCancel={() => cancelDialog.current?.showModal()}
        onConfirm={() => confirmDialog.current?.showModal()}
      />
    )}
      <dialog ref={cancelDialog} className="meituan-invoice-uploads-dialog" aria-labelledby="cancel-meituan-title">
        <h2 id="cancel-meituan-title" className="section-title">{review ? "确认需要驳回开票请求？" : "取消开票无法恢复开票任务，确认取消吗？"}</h2>
        <div className="meituan-confirm-dialog-actions">
          <Button type="button" variant="outline" onClick={() => cancelDialog.current?.close()}>取消</Button>
          <Button type="button" variant="destructive" disabled={update.isPending || !(review ? finance : owner)} onClick={() => {
            if (!cancelDialog.current?.open) return;
            cancelDialog.current.close();
            act(review ? "reject" : "cancel");
          }}>{review ? "驳回开票" : "取消开票"}</Button>
        </div>
      </dialog>
      <dialog ref={confirmDialog} className="meituan-invoice-uploads-dialog" aria-labelledby="confirm-meituan-title">
        <h2 id="confirm-meituan-title" className="section-title">{review ? "请确认开票" : "确认开票？"}</h2>
        <div className="meituan-confirm-dialog-actions">
          <Button type="button" variant="outline" onClick={() => confirmDialog.current?.close()}>取消</Button>
          <Button type="button" disabled={update.isPending || !(review ? finance : owner && good.length > 0)} onClick={() => {
            if (!confirmDialog.current?.open) return;
            confirmDialog.current.close();
            act(review ? "issue" : "submit");
          }}>确认</Button>
        </div>
      </dialog>
    {review && (
      <InvoiceApplicantInformation
        requestId={requestId}
        applicantId={invoice.applicantId}
        applicantName={invoice.applicantName}
        applicantPhone={invoice.applicantPhone}
        applicantEmail={invoice.applicantEmail}
        mailingAddress={invoice.mailingAddress}
        remarks={invoice.remarks}
        className="ui-mt-5"
      />
    )}
    {review && (
      <InvoiceReviewActions
        description="驳回后返回待确认。确认开票时将复核门店可开票余额，并更新已开票金额。"
        canIssue={finance}
        rejecting={update.isPending && update.variables.action === "reject"}
        issuing={update.isPending && update.variables.action === "issue"}
        error={update.error?.message}
        onReject={() => cancelDialog.current?.showModal()}
        onIssue={() => confirmDialog.current?.showModal()}
      />
    )}
  </section>;
}
