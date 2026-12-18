import { ArrowLeft, CheckCircle2, RotateCcw, ShieldCheck, XCircle } from "lucide-react";
import { useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { InvoicePreviewSection } from "../components/InvoicePreviewSection";
import { Button } from "../components/ui/button";
import { useAuth } from "../hooks/useAuth";
import { formatOrderDonationDateRange } from "../lib/invoiceDonationDate";
import { trpc } from "../providers/trpc";

function formatAmount(amount: number) {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: 2,
  }).format(amount);
}

function formatIdentifiers(values: unknown[]) {
  return values.flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const item = value as { fieldName?: unknown; value?: unknown };
    const identifierValue = String(item.value || "").trim();
    if (!identifierValue) return [];
    return [`${String(item.fieldName || "订单号")}：${identifierValue}`];
  });
}

export default function RefundReviewPage() {
  const navigate = useNavigate();
  const { resultId: resultIdParam } = useParams();
  const resultId = Number(resultIdParam);
  const { user } = useAuth();
  const [showRejectConfirmation, setShowRejectConfirmation] = useState(false);
  const utils = trpc.useUtils();
  const detailQuery = trpc.refund.resultDetail.useQuery(
    { id: resultId },
    { enabled: Number.isInteger(resultId) && resultId > 0 },
  );
  const approveMutation = trpc.refund.approve.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.refund.list.invalidate(),
        utils.refund.resultDetail.invalidate({ id: resultId }),
        utils.invoice.list.invalidate(),
      ]);
    },
  });
  const rejectMutation = trpc.refund.reject.useMutation({
    onSuccess: async () => {
      setShowRejectConfirmation(false);
      await Promise.all([
        utils.refund.list.invalidate(),
        utils.refund.resultDetail.invalidate({ id: resultId }),
      ]);
    },
  });

  if (!Number.isInteger(resultId) || resultId <= 0) return <Navigate to="/refunds" replace />;
  if (detailQuery.isLoading) {
    return <div className="feedback-loading">正在加载退款审核信息...</div>;
  }
  const result = detailQuery.data;
  const invoice = result?.invoice;
  if (detailQuery.error || !result || !invoice) {
    return (
      <div className="feedback-error">
        审核信息加载失败：{detailQuery.error?.message || "尚未匹配到具体票据"}
      </div>
    );
  }

  const isRedFlushed = result.status === "red_flushed";
  const isRejected = result.status === "rejected";
  const isCompleted = isRedFlushed || isRejected;
  const canApprove = user?.role === "finance" || user?.role === "admin";
  const activeOrderAllocations = invoice.orderAllocations.filter((allocation) => allocation.status === "invoiced");
  const isRefundedAllocation = (allocation: (typeof activeOrderAllocations)[number]) => result.refundOrders.some((order) => (
    order.sourceType === allocation.sourceType && order.billDetailId === allocation.billDetailId
  ));
  const refundedOrderCount = activeOrderAllocations.filter(isRefundedAllocation).length;
  const normalOrderCount = activeOrderAllocations.length - refundedOrderCount;
  const approvalSummary = normalOrderCount === 0
    ? "审核通过后，该票据红冲，所有订单已退款，不可再开票。"
    : `审核通过后，该票据红冲，${normalOrderCount}条订单为正常状态，24个月内仍可开票。`;
  const invoiceAmount = invoice.invoiceAmount > 0 ? invoice.invoiceAmount : invoice.requestedAmount;
  const donationDate = formatOrderDonationDateRange(activeOrderAllocations.map((allocation) => allocation.billDate));

  return (
    <section className="ui-mx-auto-max-w--1280px" aria-labelledby="refund-review-title">
      <div className="invoice-flow-confirmation-row">
        <div className="page-heading">
          <Button type="button" variant="ghost" size="icon" className="page-back-button" onClick={() => navigate("/refunds")} aria-label="返回退款红冲列表">
            <ArrowLeft className="icon-small" aria-hidden="true" />
          </Button>
          <div className="page-heading-title-row">
            <h1 id="refund-review-title" className="page-title">退款红冲审核</h1>
            <span className={`invoice-review-badge ${
              isRedFlushed ? "invoice-flow-confirmation-label-bg-rose-50" : isRejected ? "invoice-records-class-name" : "status-pending-review"
            }`}>
              {isRedFlushed ? <RotateCcw className="ui-size-3-5" /> : isRejected ? <XCircle className="ui-size-3-5" /> : <ShieldCheck className="ui-size-3-5" />}
              {isRedFlushed ? "已红冲" : isRejected ? "已驳回" : "待审核"}
            </span>
          </div>
        </div>
      </div>

      <section className="new-refund-request-form">
        <div className="refund-review-container">
          <h2 className="section-title">开票申请信息</h2>
        </div>
        <dl className="refund-review-dl">
          {[
            ["票据号码", invoice.invoiceNo || result.invoiceNo || "-"],
            ["开票方式", invoice.invoiceMethod === "gongyi_baobei" ? "公益宝贝统计开票" : invoice.invoiceMethod === "bytedance" ? "字节统计开票" : invoice.invoiceMethod === "order" ? "订单开票" : "流水开票"],
            ["开票金额", formatAmount(invoiceAmount)],
            ["票据抬头", invoice.title || "-"],
            ["统一社会信用代码", invoice.taxNo || "-"],
            ["申请人", invoice.applicantName],
            ["申请人手机号", invoice.applicantPhone || "-"],
            ["备注", invoice.remarks || "-"],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="ui-text-xs-text-slate-400">{label}</dt>
              <dd className="invoice-request-match-result-dd">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="refund-review-section">
          <div className="refund-review-container">
            <h2 className="section-title">整张票据订单处理</h2>
          </div>
          <div className="table-scroll">
            <table className="refund-review-table">
              <thead className="table-heading">
                <tr>
                  <th className="table-cell">明细ID</th>
                  <th className="table-cell">订单号</th>
                  <th className="table-cell">订单日期</th>
                  <th className="table-cell">认账字段</th>
                  <th className="invoice-review-th">开票金额</th>
                  <th className="table-cell">处理结果</th>
                </tr>
              </thead>
              <tbody className="ui-divide-y-divide-slate-100">
                {activeOrderAllocations.map((allocation) => {
                  const isRefundedOrder = isRefundedAllocation(allocation);
                  return <tr key={allocation.id}>
                    <td className="table-cell-id table-cell">{allocation.billDetailId}</td>
                    <td className="refund-review-td">
                      {formatIdentifiers(allocation.identifiers).map((value) => <p key={value}>{value}</p>)}
                    </td>
                    <td className="refund-review-td-px-5">{allocation.billDate}</td>
                    <td className="refund-review-td-px-5-py-3">{allocation.descriptionFieldName}：{allocation.description}</td>
                    <td className="table-value table-cell">{formatAmount(allocation.invoicedAmount)}</td>
                    <td className="table-cell"><span title={isRejected ? "未执行退款红冲" : isRefundedOrder ? "无法再开票" : "可重新开票"} className={`refund-review-badge ${isRejected ? "ui-bg-slate-100-text-slate-600" : isRefundedOrder ? "ui-bg-rose-50-text-rose-700" : "ui-bg-sky-50-text-sky-700"}`}>{isRejected ? "已驳回，保持原占用" : isRefundedOrder ? "退款" : "正常"}</span></td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
      </section>

      <InvoicePreviewSection stage="refund" invoice={invoice} refundInvoiceNo={result.invoiceNo} refundReviewer={result.reviewerAccount} donationDate={donationDate} />

      <div className="refund-review-row">
        <p className="help-text">{isRejected ? "该票据已驳回，未执行红冲，也未修改任何订单占用。" : approvalSummary}</p>
        {!isCompleted ? (
          <div className="invoice-review-actions-row">
            <Button
              type="button"
              variant="outline"
              disabled={!canApprove || approveMutation.isPending || rejectMutation.isPending}
              title={canApprove ? undefined : "只有财务人员或管理员可以审核退款红冲"}
              onClick={() => setShowRejectConfirmation(true)}
              className="refund-review-button"
            >
              <XCircle className="icon-small" aria-hidden="true" />驳回
            </Button>
            <Button
              type="button"
              disabled={!canApprove || approveMutation.isPending || rejectMutation.isPending}
              title={canApprove ? undefined : "只有财务人员或管理员可以审核退款红冲"}
              onClick={() => approveMutation.mutate({ resultId })}
              className="new-refund-request-button-h-10"
            >
              <CheckCircle2 className="icon-small" aria-hidden="true" />
              {approveMutation.isPending ? "提交中..." : "审核通过"}
            </Button>
          </div>
        ) : null}
        {approveMutation.error ? <p className="invoice-review-actions-p">{approveMutation.error.message}</p> : null}
        {rejectMutation.error ? <p className="invoice-review-actions-p">{rejectMutation.error.message}</p> : null}
      </div>

      {showRejectConfirmation ? (
        <div className="new-refund-request-row-fixed" role="alertdialog" aria-modal="true" aria-labelledby="refund-reject-title">
          <div className="refund-review-container-w-full">
            <span className="refund-review-badge-flex"><XCircle className="icon-medium" /></span>
            <h2 id="refund-reject-title" className="section-title ui-mt-4">确认驳回该票据？</h2>
            <p className="new-refund-request-p">驳回后票据 {result.invoiceNo} 不会执行红冲，订单占用保持不变；本次匹配和驳回操作会保留审计记录。</p>
            <div className="invoice-flow-confirmation-row-mt-6">
              <Button type="button" variant="outline" disabled={rejectMutation.isPending} onClick={() => setShowRejectConfirmation(false)}>取消</Button>
              <Button type="button" disabled={rejectMutation.isPending} className="refund-review-button-bg-slate-700" onClick={() => rejectMutation.mutate({ resultId })}>{rejectMutation.isPending ? "驳回中..." : "确认驳回"}</Button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
