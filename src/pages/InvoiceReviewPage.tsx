import InvoiceStatusBadge from "../components/InvoiceStatusBadge";
import { BytedanceReviewDetails } from "../components/BytedanceInvoiceDetails";
import {
  ArrowLeft,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { InvoicePreviewSection } from "../components/InvoicePreviewSection";
import { InvoiceApplicantInformation } from "../components/InvoiceApplicantInformation";
import { InvoiceRequestMatchResult } from "../components/InvoiceRequestMatchResult";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { InvoiceReviewActions } from "../components/InvoiceReviewActions";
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

function formatDonationDate(transactionTime: string) {
  return transactionTime.match(/^\d{4}-\d{2}-\d{2}/)?.[0] || "-";
}

export default function InvoiceReviewPage() {
  const navigate = useNavigate();
  const { invoiceId } = useParams();
  const requestId = Number(invoiceId);
  const { user } = useAuth();
  const [platformAmounts, setPlatformAmounts] = useState<Record<string, string>>({});
  const utils = trpc.useUtils();
  const detailQuery = trpc.invoice.detail.useQuery(
    { id: requestId },
    { enabled: Number.isInteger(requestId) && requestId > 0 },
  );
  useEffect(() => {
    setPlatformAmounts({});
  }, [requestId]);
  const review = detailQuery.data;
  const selectedCandidate = review?.invoiceMethod === "bank_flow"
    ? review.candidates.find((candidate) => candidate.isSelected)
    : undefined;
  const markIssuedMutation = trpc.invoice.markIssued.useMutation({
    onSuccess: async () => {
      navigate("/invoices", { replace: true });
      await Promise.all([
        utils.invoice.list.invalidate(),
        utils.invoice.detail.invalidate({ id: requestId }),
      ]);
    },
  });
  const rejectReviewMutation = trpc.invoice.rejectReview.useMutation({
    onSuccess: async () => {
      navigate("/invoices", { replace: true });
      await Promise.all([
        utils.invoice.list.invalidate(),
        utils.invoice.detail.invalidate({ id: requestId }),
      ]);
    },
  });

  if (!Number.isInteger(requestId) || requestId <= 0) {
    return <Navigate to="/invoices" replace />;
  }
  if (review?.meituanLines) return <Navigate to={`/invoices/${requestId}/meituan-review`} replace />;
  if (review?.status === "pending_confirmation") {
    if (review.invoiceMethod === "gongyi_baobei") return <Navigate to={`/invoices/${requestId}/gongyi-baobei-confirm`} replace />;
    if (review.invoiceMethod === "bytedance") return <Navigate to={`/invoices/${requestId}/bytedance-confirm`} replace />;
    return <Navigate to={review.invoiceMethod === "order"
      ? `/invoices/${requestId}/order-confirm`
      : `/invoices/${requestId}/confirm`} replace />;
  }
  if (review && review.status !== "pending_review" && review.status !== "invoicing") {
    return <Navigate to="/invoices" replace />;
  }
  if (detailQuery.isLoading) {
    return <div className="feedback-loading">正在加载开票审核信息...</div>;
  }
  if (
    detailQuery.error
    || !review
    || (review.invoiceMethod === "bank_flow" && !selectedCandidate)
    || (review.invoiceMethod !== "bank_flow" && review.orderAllocations.filter((item) => item.status !== "released").length === 0)
  ) {
    return (
      <div className="feedback-error">
        审核信息加载失败：{detailQuery.error?.message || "申请尚未完成明细预占"}
      </div>
    );
  }

  const isPendingReview = review.status === "pending_review";
  const pendingReviewTitle = review.invoiceMethod === "gongyi_baobei" ? "公益宝贝统计开票" : review.invoiceMethod === "bytedance" ? "字节统计开票" : review.invoiceMethod === "order" ? "订单明细开票" : "银行流水开票";
  const canIssue = user?.role === "finance" || user?.role === "admin";
  const previewAmount = review.requestedAmount;
  const fundraisingPlatformOptions = review.fundraisingPlatformOptions || [];
  const platformAllocationTotalCents = fundraisingPlatformOptions.length > 1
    ? fundraisingPlatformOptions.reduce(
      (total, platform) => total + Math.round(Number(platformAmounts[platform.platformId] || 0) * 100),
      0,
    )
    : Math.round(previewAmount * 100);
  const expectedPlatformAllocationCents = Math.round(previewAmount * 100);
  const platformAllocationReady = fundraisingPlatformOptions.length <= 1
    || platformAllocationTotalCents === expectedPlatformAllocationCents;
  const buildPlatformAllocations = () => {
    if (fundraisingPlatformOptions.length === 0) return [];
    if (fundraisingPlatformOptions.length === 1) {
      return [{
        platformId: fundraisingPlatformOptions[0].platformId,
        amount: previewAmount,
      }];
    }
    return fundraisingPlatformOptions
      .map((platform) => ({
        platformId: platform.platformId,
        amount: Number(platformAmounts[platform.platformId] || 0),
      }))
      .filter((allocation) => allocation.amount > 0);
  };
  const activeOrderAllocations = review.invoiceMethod !== "bank_flow"
    ? review.orderAllocations.filter((allocation) => allocation.status !== "released")
    : [];
  const orderCandidateByBillDetailId = review.invoiceMethod === "order"
    ? new Map(review.candidates.map((candidate) => [candidate.billDetailId, candidate] as const))
    : new Map();
  const donationDate = review.invoiceMethod !== "bank_flow"
    ? formatOrderDonationDateRange(activeOrderAllocations.map((allocation) => allocation.billDate))
    : formatDonationDate(selectedCandidate!.transactionTime);

  return (
    <section className="ui-mx-auto-max-w--1280px" aria-labelledby="invoice-review-title">
      <div className="invoice-flow-confirmation-row">
        <div className="page-heading">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="page-back-button"
            onClick={() => navigate("/invoices")}
            aria-label="返回开票记录"
          >
            <ArrowLeft className="icon-small" aria-hidden="true" />
          </Button>
          <div className="page-heading-title-row">
            <h1
              id="invoice-review-title"
              className="page-title"
            >
              {isPendingReview ? pendingReviewTitle : "开票审核"}
            </h1>
            <InvoiceStatusBadge status={review.status} />
          </div>
          {!isPendingReview && (
            <p className="page-heading-description">
              核对票据内容、{review.invoiceMethod === "bank_flow" ? "流水余额" : "订单明细"}和本次实际开票金额。
            </p>
          )}
        </div>
        <div className="invoice-flow-confirmation-container-rounded-lg">
          审核单号：
          <span className="invoice-flow-confirmation-label-ml-1">{review.requestNo}</span>
        </div>
      </div>

      {(review.invoiceMethod === "bytedance" || review.invoiceMethod === "gongyi_baobei") ? <BytedanceReviewDetails key={review.id} invoice={review} /> : review.invoiceMethod === "bank_flow" ? (
        <InvoiceRequestMatchResult
          request={review}
          candidates={[selectedCandidate!]}
          mode="review"
        />
      ) : (
        <section className="invoice-applicant-information-section">
          <div className="invoice-flow-confirmation-row-flex-flex-wrap">
            <div>
              <h2 className="section-title">订单明细</h2>
              <p className="invoice-applicant-information-p">以下明细已被本申请唯一占用，金额由系统按订单事实汇总。</p>
            </div>
            <span className="invoice-review-badge-rounded-full">
              共 {activeOrderAllocations.length} 条唯一明细
            </span>
          </div>
          <div className="table-scroll">
            <table className="invoice-review-table min-w-[820px]">
              <thead className="table-heading ui-border-b-border-slate-100">
                <tr>
                  <th className="table-cell">明细 ID</th>
                  <th className="table-cell">账单日期</th>
                  <th className="table-cell">账单号</th>
                  <th className="table-cell">平台项目名称</th>
                  <th className="invoice-review-th">开票金额</th>
                </tr>
              </thead>
              <tbody className="ui-divide-y-divide-slate-100">
                {activeOrderAllocations.map((allocation) => (
                  <tr key={allocation.id} className="ui-text-slate-600">
                    <td className="table-cell-id table-cell">{allocation.billDetailId}</td>
                    <td className="table-date table-cell">{allocation.billDate}</td>
                    <td className="table-cell-id table-cell">{allocation.billNo || "-"}</td>
                    <td className="invoice-review-td">
                      {orderCandidateByBillDetailId.get(allocation.billDetailId)?.platformProjectNames.join("、") || "-"}
                    </td>
                    <td className="table-value table-cell">
                      {formatAmount(allocation.reservedAmount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="invoice-flow-confirmation-section">
        <div className="invoice-applicant-information-container">
          <h2 className="section-title">公益平台归属</h2>
          <p className="invoice-applicant-information-p">
            用于数据面板按公益平台汇总已开票金额；未识别到公益平台的银行直捐不会计入公益平台统计。
          </p>
        </div>
        <div className="invoice-review-container">
          {fundraisingPlatformOptions.length === 0 ? (
            <p className="ui-text-sm-text-slate-500">本次开票没有可归属的公益平台。</p>
          ) : fundraisingPlatformOptions.length === 1 ? (
            <div className="invoice-review-row">
              <div>
                <p className="table-name">{fundraisingPlatformOptions[0].name}</p>
                <p className="help-text ui-mt-0-5-font-mono">{fundraisingPlatformOptions[0].platformId}</p>
              </div>
              <span className="invoice-review-label">{formatAmount(previewAmount)}</span>
            </div>
          ) : (
            <div className="ui-space-y-3">
              {fundraisingPlatformOptions.map((platform) => (
                <label
                  key={platform.platformId}
                  className="invoice-review-label-flex"
                >
                  <span className="ui-min-w-0-flex-1">
                    <span className="invoice-review-label-block">{platform.name}</span>
                    <span className="invoice-review-label-mt-0-5">{platform.platformId}</span>
                  </span>
                  <span className="ui-text-sm-text-slate-400">¥</span>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    className="invoice-review-input"
                    value={platformAmounts[platform.platformId] || ""}
                    onChange={(event) => setPlatformAmounts((current) => ({
                      ...current,
                      [platform.platformId]: event.target.value,
                    }))}
                    placeholder="0.00"
                  />
                </label>
              ))}
              <div className="invoice-review-row-flex">
                <span className="ui-text-slate-500">归属合计</span>
                <span className={platformAllocationReady ? "ui-font-semibold-text-emerald-700" : "ui-font-semibold-text-rose-600"}>
                  {formatAmount(platformAllocationTotalCents / 100)} / {formatAmount(previewAmount)}
                </span>
              </div>
              {!platformAllocationReady ? (
                <p className="invoice-review-p">各公益平台归属金额合计必须等于本次实际开票金额。</p>
              ) : null}
            </div>
          )}
        </div>
      </section>

      <InvoicePreviewSection stage="review" invoice={review} currentReviewerAccount={canIssue ? user?.username : null} donationDate={donationDate} />

      <InvoiceApplicantInformation
        requestId={requestId}
        applicantId={review.applicantId}
        applicantName={review.applicantName}
        applicantPhone={review.applicantPhone}
        applicantEmail={review.applicantEmail}
        mailingAddress={review.mailingAddress}
        remarks={review.remarks}
        className="ui-mt-5"
      />

      <InvoiceReviewActions
        canIssue={canIssue}
        rejecting={rejectReviewMutation.isPending}
        issuing={markIssuedMutation.isPending}
        issueDisabledReason={platformAllocationReady ? undefined : "公益平台归属金额合计必须等于本次开票金额"}
        error={rejectReviewMutation.error?.message || markIssuedMutation.error?.message}
        onReject={() => rejectReviewMutation.mutate({ requestId })}
        onIssue={() => markIssuedMutation.mutate({ requestId, platformAllocations: buildPlatformAllocations() })}
      />
    </section>
  );
}
