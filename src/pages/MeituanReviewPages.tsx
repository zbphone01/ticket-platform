import { ArrowLeft } from "lucide-react";
import { useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { InvoiceApplicantInformation } from "../components/InvoiceApplicantInformation";
import { InvoiceConfirmationActions } from "../components/InvoiceConfirmationActions";
import { InvoiceReviewActions } from "../components/InvoiceReviewActions";
import InvoiceStatusBadge from "../components/InvoiceStatusBadge";
import ListPagination from "../components/ListPagination";
import { Button } from "../components/ui/button";
import { useAuth } from "../hooks/useAuth";
import { LIST_PAGE_SIZE } from "../lib/listPagination";
import { trpc } from "../providers/trpc";

export function MeituanConfirmationPage() {
  return <BatchPage review={false} />;
}
export function MeituanReviewPage() {
  return <BatchPage review />;
}

// 旧批次的原因快照只记录失败类型，没有当时的余额。
function displayReason(reason?: string) {
  if (
    reason === "该门店没有认账收入" ||
    reason === "没有该门店认账收入" ||
    (reason?.startsWith("门店 ") && reason.endsWith("：该年度无记录"))
  ) {
    return "门店无收入";
  }
  if (reason?.startsWith("门店 ") && reason.endsWith("：可开票余额不足")) return "余额不足";
  if (reason === "该门店无可开票收入") return "无可开票额";
  return reason;
}

type Category = "full" | "partial" | "blocked";
type SubmitAction = "submit" | "submit_available";

const REVIEW_PREVIEW_SIZE = 2;
const amountInCents = (amount: string) => BigInt(amount.replace(".", ""));
const displayAmount = (cents: bigint, group = false) =>
  `${group ? (cents / 100n).toLocaleString("zh-CN") : cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;

function BatchPage({ review }: { review: boolean }) {
  const requestId = Number(useParams().invoiceId);
  const navigate = useNavigate();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const [category, setCategory] = useState<Category>("full");
  const [submission, setSubmission] = useState<{ action: SubmitAction; amount: bigint; snapshot?: string }>({
    action: "submit",
    amount: 0n,
  });
  const [page, setPage] = useState(1);
  const [expandedReviewId, setExpandedReviewId] = useState<number | null>(null);
  function selectCategory(next: Category) {
    if (next === category) return;
    setCategory(next);
    setPage(1);
  }
  const confirmDialog = useRef<HTMLDialogElement>(null);
  const cancelDialog = useRef<HTMLDialogElement>(null);
  const valid = Number.isSafeInteger(requestId) && requestId > 0;
  const detail = trpc.invoice.detail.useQuery({ id: requestId }, { enabled: valid });
  const update = trpc.invoice.processMeituanRequest.useMutation({
    onError: async (_error, { action }) => {
      if (action === "submit" || action === "submit_available") {
        await utils.invoice.detail.invalidate({ id: requestId });
      }
    },
    onSuccess: async ({ status }, { action }) => {
      if (
        action === "reject" ||
        ((action === "submit" || action === "submit_available") && status === "pending_review")
      ) {
        navigate("/invoices", { replace: true });
      } else {
        const next =
          status === "invoice_success"
            ? "success"
            : status === "pending_confirmation"
              ? "meituan-confirm"
              : "";
        navigate(next ? `/invoices/${requestId}/${next}` : "/invoices", { replace: true });
      }
      await Promise.all([
        utils.invoice.detail.invalidate({ id: requestId }),
        utils.invoice.list.invalidate(),
        utils.dashboard.meituanMerchantSummary.invalidate(),
        ...(status === "invoice_success"
          ? [utils.dashboard.publicPlatformSummary.invalidate(), utils.dashboard.summaryMetrics.invalidate()]
          : []),
      ]);
    },
  });
  if (!valid) return <Navigate to="/invoices" replace />;
  if (detail.isLoading) return <p className="feedback-loading">正在加载美团开票请求…</p>;
  const invoice = detail.data;
  if (!invoice?.meituanLines || detail.error)
    return (
      <p role="alert" className="feedback-error">
        美团开票请求加载失败
      </p>
    );
  const base = `/invoices/${requestId}`;
  if (invoice.status === "invoice_success") return <Navigate to={base + "/success"} replace />;
  if (invoice.status !== "pending_confirmation" && invoice.status !== "pending_review")
    return <Navigate to="/invoices" replace />;
  if (review !== (invoice.status === "pending_review"))
    return <Navigate to={base + (review ? "/meituan-confirm" : "/meituan-review")} replace />;
  const good = invoice.meituanLines.filter((line) => !line.reason && !line.excluded);
  const partial = invoice.meituanLines.filter(
    (line) => line.reason && !line.excluded && line.availableAmount,
  );
  const blocked = invoice.meituanLines.filter(
    (line) => line.excluded || (line.reason && !line.availableAmount),
  );
  const categories = [
    { id: "full", label: "可全额开票", lines: good },
    { id: "partial", label: "可部分金额开票", lines: partial },
    { id: "blocked", label: "不能开票", lines: blocked },
  ] as const;
  const showPartial = !review && category === "partial";
  const lines = review ? good : categories.find((tab) => tab.id === category)!.lines;
  const canExpandReview = review && lines.length > REVIEW_PREVIEW_SIZE;
  const reviewExpanded = expandedReviewId === requestId;
  const pageLines = review && !reviewExpanded
    ? lines.slice(0, REVIEW_PREVIEW_SIZE)
    : lines.slice((page - 1) * LIST_PAGE_SIZE, page * LIST_PAGE_SIZE);

  // 送审金额按整批可开明细汇总，切换分类或翻页只影响展示。
  const fullAmount = good.reduce((sum, line) => sum + amountInCents(line.amount), 0n);
  const availableAmount = partial.reduce(
    (sum, line) => sum + amountInCents(line.availableAmount!),
    fullAmount,
  );
  const { action: submitAction, amount: submitAmount } = submission;
  const fullLabel = "送审可全额开票请求";
  const availableLabel = "送审可开票请求";
  const owner = user?.id === invoice.applicantId;
  const finance = user?.role === "finance" || user?.role === "admin";
  const act = (action: SubmitAction | "cancel" | "issue" | "reject") => {
    update.mutate({
      requestId,
      action,
      expectedSnapshot: submission.snapshot,
      expectedAmount:
        action === "submit" || action === "submit_available" ? displayAmount(submitAmount) : undefined,
    });
  };

  function confirmSubmission(action: SubmitAction) {
    setSubmission({ action, snapshot: invoice?.meituanSnapshot, amount: action === "submit" ? fullAmount : availableAmount });
    confirmDialog.current?.showModal();
  }

  return (
    <section className="ui-w-full">
      <header className="page-heading page-heading-spaced">
        <Button asChild variant="ghost" size="icon" className="page-back-button">
          <Link to="/invoices" aria-label="返回开票记录">
            <ArrowLeft className="icon-small" aria-hidden="true" />
          </Link>
        </Button>
        <div className="page-heading-title-row">
          <h1 className="page-title">美团统计开票</h1>
          <InvoiceStatusBadge status={invoice.status} />
        </div>
      </header>
      {!review && (
        <div className="meituan-review-row">
          <div className="meituan-review-row-flex">
            {categories.map((tab) => (
              <Button
                key={tab.id}
                size="sm"
                variant={category === tab.id ? "default" : "ghost"}
                aria-pressed={category === tab.id}
                onClick={() => selectCategory(tab.id)}
              >
                {tab.label}（{tab.lines.length}）
              </Button>
            ))}
          </div>
        </div>
      )}
      <section
        className={
          review
            ? "invoice-applicant-information-section meituan-invoice-results-frame"
            : "invoice-applicant-information-section"
        }
      >
        <div className="invoice-flow-confirmation-row-flex-flex-wrap">
          <div>
            <h2 className="section-title">发票请求明细</h2>
            <p className="invoice-applicant-information-p">
              以下明细为美团开票请求信息，开票不与订单明细对应
            </p>
          </div>
          {canExpandReview ? (
            <button
              type="button"
              className="invoice-review-badge-rounded-full cursor-pointer hover:bg-emerald-100"
              aria-expanded={reviewExpanded}
              aria-controls="meituan-review-details"
              onClick={() => {
                setExpandedReviewId(reviewExpanded ? null : requestId);
                setPage(1);
              }}
            >
              {reviewExpanded ? "收起" : `展开共${lines.length}条明细`}
            </button>
          ) : (
            <span className="invoice-review-badge-rounded-full">共 {lines.length} 条明细</span>
          )}
        </div>
        <div id={review ? "meituan-review-details" : undefined}>
          <table
            className={`invoice-review-table${review ? " meituan-invoice-results-table" : " meituan-confirmation-table"}`}
          >
            <thead className="table-heading ui-border-b-border-slate-100">
              <tr>
                <th scope="col" className="table-cell">
                  美团发票ID
                </th>
                <th scope="col" className="table-cell">
                  门店ID
                </th>
                <th scope="col" className="table-cell">
                  捐款人/单位
                </th>
                <th scope="col" className="invoice-review-th">
                  {review ? "开票金额" : "申请金额"}
                </th>
                <th scope="col" className="table-cell">
                  纳税人识别号
                </th>
                <th scope="col" className="table-cell">
                  项目
                </th>
                <th scope="col" className={review ? "table-cell text-center" : "table-cell"}>
                  {review ? "票据预览" : "状态"}
                </th>
              </tr>
            </thead>
            <tbody className="ui-divide-y-divide-slate-100">
              {pageLines.map((line) => (
                <tr key={line.invoiceId} className="ui-text-slate-600">
                  <td className="table-cell-id table-cell whitespace-normal">{line.invoiceId}</td>
                  <td className="table-cell-id table-cell whitespace-pre-line">
                    {showPartial && line.availableShares?.length
                      ? line.storeIds.map(id => `${id}（可开 ${line.availableShares?.find(share => share.storeId === id)?.amount ?? "0.00"} 元）`).join("\n")
                      : line.storeIds.join("\n") || "—"}
                  </td>
                  <td className="table-name table-cell">{line.donor || "—"}</td>
                  <td className="table-value table-cell">{line.amount}</td>
                  <td className="table-cell-id table-cell whitespace-normal">{line.taxNo || "—"}</td>
                  <td className="table-cell">{line.project || "—"}</td>
                  <td className={`table-cell text-xs${review ? " text-center" : ""}`}>
                    {review ? (
                      <Link
                        to={`${base}/meituan-review/preview/${encodeURIComponent(line.invoiceId)}`}
                        aria-label={`预览美团发票 ${line.invoiceId}`}
                        className="text-sky-700 underline"
                      >
                        预览
                      </Link>
                    ) : showPartial ? (
                      `可开票${line.availableAmount}`
                    ) : (
                      displayReason(line.reason) || "可开票"
                    )}
                  </td>
                </tr>
              ))}
              {!lines.length && (
                <tr>
                  <td colSpan={7} className="meituan-review-td">
                    暂无此类开票请求
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      {review && reviewExpanded && <ListPagination page={page} total={lines.length} loading={false} onPageChange={setPage} />}
      {review && (
        <section className="invoice-flow-confirmation-section">
          <div className="invoice-applicant-information-container">
            <h2 className="section-title">公益平台归属</h2>
            <p className="invoice-applicant-information-p">确认开票后，实际开票金额计入美团公益。</p>
          </div>
          <div className="invoice-review-container">
            <div className="invoice-review-row">
              <p className="table-name">美团公益</p>
              <span className="invoice-review-label">¥{displayAmount(fullAmount, true)}</span>
            </div>
          </div>
        </section>
      )}
      {!review && (
        <div className="meituan-confirmation-footer">
          <ListPagination page={page} total={lines.length} loading={false} onPageChange={setPage} />
          <InvoiceConfirmationActions
            confirmLabel={availableAmount === 0n ? "重新检查可开金额" : `${fullLabel}（${displayAmount(fullAmount, true)}元）`}
            cancelLabel="取消开票"
            confirming={update.isPending && update.variables.action === "submit"}
            cancelling={update.isPending && update.variables.action === "cancel"}
            disabled={!owner}
            confirmDisabled={fullAmount === 0n && availableAmount > 0n}
            secondaryConfirm={{
              label: `${availableLabel}（${displayAmount(availableAmount, true)}元）`,
              disabled: availableAmount === 0n,
              pending: update.isPending && update.variables.action === "submit_available",
              onClick: () => confirmSubmission("submit_available"),
            }}
            error={update.error?.message || update.data?.message}
            onCancel={() => cancelDialog.current?.showModal()}
            onConfirm={() => availableAmount === 0n
              ? update.mutate({ requestId, action: "submit", expectedAmount: "0.00", expectedSnapshot: invoice.meituanSnapshot })
              : confirmSubmission("submit")}
          />
        </div>
      )}
      {!review && (
        <>
          <dialog
            ref={cancelDialog}
            className="meituan-invoice-uploads-dialog"
            aria-labelledby="cancel-meituan-title"
          >
            <h2 id="cancel-meituan-title" className="section-title">
              取消开票无法恢复开票任务，确认取消吗？
            </h2>
            <div className="meituan-confirm-dialog-actions">
              <Button type="button" variant="outline" onClick={() => cancelDialog.current?.close()}>
                取消
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={update.isPending || !owner}
                onClick={() => {
                  if (!cancelDialog.current?.open) return;
                  cancelDialog.current.close();
                  act("cancel");
                }}
              >
                取消开票
              </Button>
            </div>
          </dialog>
          <dialog
            ref={confirmDialog}
            className="meituan-invoice-uploads-dialog"
            aria-labelledby="confirm-meituan-title"
          >
            <h2 id="confirm-meituan-title" className="section-title">
              {`确认${submitAction === "submit" ? fullLabel : availableLabel}（${displayAmount(submitAmount, true)}元）？`}
            </h2>
            <div className="meituan-confirm-dialog-actions">
              <Button type="button" variant="outline" onClick={() => confirmDialog.current?.close()}>
                取消
              </Button>
              <Button
                type="button"
                disabled={update.isPending || !owner || submitAmount <= 0n}
                onClick={() => {
                  if (!confirmDialog.current?.open) return;
                  confirmDialog.current.close();
                  act(submitAction);
                }}
              >
                确认
              </Button>
            </div>
          </dialog>
        </>
      )}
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
          canIssue={finance}
          rejecting={update.isPending && update.variables.action === "reject"}
          issuing={update.isPending && update.variables.action === "issue"}
          error={update.error?.message}
          onReject={() => act("reject")}
          onIssue={() => act("issue")}
        />
      )}
    </section>
  );
}
