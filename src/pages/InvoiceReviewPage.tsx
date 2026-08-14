import {
  ArrowLeft,
  CheckCircle2,
  ShieldCheck,
  Undo2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import {
  InvoiceTicketPreview,
  type InvoicePreviewData,
} from "../components/InvoicePreviewModal";
import { InvoiceApplicantInformation } from "../components/InvoiceApplicantInformation";
import { InvoiceRequestMatchResult } from "../components/InvoiceRequestMatchResult";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { useAuth } from "../hooks/useAuth";
import { formatOrderDonationDateRange } from "../lib/invoiceDonationDate";
import {
  buildInvoiceTicketInformation,
  resolveInvoiceTicketIdentity,
} from "../lib/invoiceTicketInformation";
import { formatRmbUppercase } from "../lib/rmbUppercase";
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
  if (review?.status === "pending_confirmation") {
    return <Navigate to={review.invoiceMethod === "order"
      ? `/invoices/${requestId}/order-confirm`
      : `/invoices/${requestId}/confirm`} replace />;
  }
  if (review && review.status !== "pending_review" && review.status !== "invoicing") {
    return <Navigate to="/invoices" replace />;
  }
  if (detailQuery.isLoading) {
    return <div className="py-16 text-center text-sm text-slate-500">正在加载开票审核信息...</div>;
  }
  if (
    detailQuery.error
    || !review
    || (review.invoiceMethod === "bank_flow" && !selectedCandidate)
    || (review.invoiceMethod === "order" && review.orderAllocations.filter((item) => item.status !== "released").length === 0)
  ) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700">
        审核信息加载失败：{detailQuery.error?.message || "申请尚未完成明细预占"}
      </div>
    );
  }

  const canIssue = user?.role === "finance" || user?.role === "admin";
  const mutationIsPending = markIssuedMutation.isPending || rejectReviewMutation.isPending;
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
  const activeOrderAllocations = review.invoiceMethod === "order"
    ? review.orderAllocations.filter((allocation) => allocation.status !== "released")
    : [];
  const orderCandidateByBillDetailId = review.invoiceMethod === "order"
    ? new Map(review.candidates.map((candidate) => [candidate.billDetailId, candidate] as const))
    : new Map();
  const donationDate = review.invoiceMethod === "order"
    ? formatOrderDonationDateRange(activeOrderAllocations.map((allocation) => allocation.billDate))
    : formatDonationDate(selectedCandidate!.transactionTime);
  const ticketInformation = buildInvoiceTicketInformation({
    autoFillProjectInfo: review.autoFillProjectInfoSnapshot,
    autoFillDonationDate: review.autoFillDonationDateSnapshot,
    recognitionProjectNames: review.recognitionProjectNames,
    donationDate,
  });
  const ticketIdentity = resolveInvoiceTicketIdentity({
    ticketCodeSnapshot: review.ticketCodeSnapshot,
    reviewerModeSnapshot: review.reviewerModeSnapshot,
    customReviewerSnapshot: review.customReviewerSnapshot,
    payeeSnapshot: review.payeeSnapshot,
    reviewerAccount: review.reviewerAccount,
    currentReviewerAccount: canIssue ? user?.username : null,
    legacyTicketCode: "xxxxxxxx",
    legacyReviewer: "待审核",
    legacyPayee: review.applicantName,
  });
  const preview: InvoicePreviewData = {
    ticketCode: ticketIdentity.ticketCode,
    payerCreditCode: review.taxNo || "-",
    payerName: review.title || "-",
    ticketNo: "xxxxxxxxxx",
    verificationCode: "xxxxxx",
    invoiceDate: "xxxx-xx-xx",
    items: [{
      projectCode: "997001",
      projectName: "公益性捐赠款",
      unit: "元",
      quantity: "1",
      standard: previewAmount.toFixed(2),
      amount: previewAmount.toFixed(2),
      remarks: ticketInformation.remarks,
    }],
    amountUppercase: formatRmbUppercase(previewAmount),
    amountLowercase: previewAmount.toFixed(2),
    otherInfo: ticketInformation.otherInfo,
    receivingUnit: "北京市企业家环保基金会",
    reviewer: ticketIdentity.reviewer,
    payee: ticketIdentity.payee,
  };

  return (
    <section className="mx-auto max-w-[1280px]" aria-labelledby="invoice-review-title">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="rounded-lg text-slate-500 hover:bg-white hover:text-sky-700"
            onClick={() => navigate("/invoices")}
            aria-label="返回开票记录"
          >
            <ArrowLeft className="size-4" />
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1
                id="invoice-review-title"
                className="text-xl font-semibold tracking-tight text-slate-900"
              >
                开票审核
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
                <ShieldCheck className="size-3.5" aria-hidden="true" />
                待审核
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              核对票据内容、{review.invoiceMethod === "order" ? "订单明细" : "流水余额"}和本次实际开票金额。
            </p>
          </div>
        </div>
        <div className="rounded-lg border border-sky-100 bg-white px-3 py-2 text-xs text-slate-500 shadow-sm">
          审核单号：
          <span className="ml-1 font-mono font-medium text-slate-700">{review.requestNo}</span>
        </div>
      </div>

      {review.invoiceMethod === "bank_flow" ? (
        <InvoiceRequestMatchResult
          request={review}
          candidates={[selectedCandidate!]}
          mode="review"
        />
      ) : (
        <section className="overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_10px_30px_rgba(69,135,173,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-100 bg-sky-50/50 px-5 py-4 sm:px-6">
            <div>
              <h2 className="text-base font-semibold text-slate-800">订单明细</h2>
              <p className="mt-1 text-xs text-slate-500">以下明细已被本申请唯一占用，金额由系统按订单事实汇总。</p>
            </div>
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
              共 {activeOrderAllocations.length} 条唯一明细
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-3">明细 ID</th>
                  <th className="px-5 py-3">账单日期</th>
                  <th className="px-5 py-3">账单号</th>
                  <th className="px-5 py-3">平台项目名称</th>
                  <th className="px-5 py-3 text-right">开票金额</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeOrderAllocations.map((allocation) => (
                  <tr key={allocation.id} className="text-slate-600">
                    <td className="px-5 py-3 font-mono text-xs">{allocation.billDetailId}</td>
                    <td className="px-5 py-3 tabular-nums">{allocation.billDate}</td>
                    <td className="px-5 py-3 font-mono text-xs">{allocation.billNo || "-"}</td>
                    <td className="max-w-md px-5 py-3">
                      {orderCandidateByBillDetailId.get(allocation.billDetailId)?.platformProjectNames.join("、") || "-"}
                    </td>
                    <td className="px-5 py-3 text-right font-semibold tabular-nums text-slate-800">
                      {formatAmount(allocation.reservedAmount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="mt-5 overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_10px_30px_rgba(69,135,173,0.06)]">
        <div className="border-b border-sky-100 bg-sky-50/50 px-5 py-4 sm:px-6">
          <h2 className="text-base font-semibold text-slate-800">公益平台归属</h2>
          <p className="mt-1 text-xs text-slate-500">
            用于数据面板按公益平台汇总已开票金额；未识别到公益平台的银行直捐不会计入公益平台统计。
          </p>
        </div>
        <div className="px-5 py-4 sm:px-6">
          {fundraisingPlatformOptions.length === 0 ? (
            <p className="text-sm text-slate-500">本次开票没有可归属的公益平台。</p>
          ) : fundraisingPlatformOptions.length === 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-100 bg-emerald-50/50 px-4 py-3">
              <div>
                <p className="text-sm font-medium text-slate-700">{fundraisingPlatformOptions[0].name}</p>
                <p className="mt-0.5 font-mono text-xs text-slate-400">{fundraisingPlatformOptions[0].platformId}</p>
              </div>
              <span className="font-semibold tabular-nums text-emerald-700">{formatAmount(previewAmount)}</span>
            </div>
          ) : (
            <div className="space-y-3">
              {fundraisingPlatformOptions.map((platform) => (
                <label
                  key={platform.platformId}
                  className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-100 px-4 py-3 sm:flex-nowrap"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-slate-700">{platform.name}</span>
                    <span className="mt-0.5 block font-mono text-xs text-slate-400">{platform.platformId}</span>
                  </span>
                  <span className="text-sm text-slate-400">¥</span>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    className="w-40 text-right tabular-nums"
                    value={platformAmounts[platform.platformId] || ""}
                    onChange={(event) => setPlatformAmounts((current) => ({
                      ...current,
                      [platform.platformId]: event.target.value,
                    }))}
                    placeholder="0.00"
                  />
                </label>
              ))}
              <div className="flex flex-wrap items-center justify-end gap-2 text-sm">
                <span className="text-slate-500">归属合计</span>
                <span className={platformAllocationReady ? "font-semibold text-emerald-700" : "font-semibold text-rose-600"}>
                  {formatAmount(platformAllocationTotalCents / 100)} / {formatAmount(previewAmount)}
                </span>
              </div>
              {!platformAllocationReady ? (
                <p className="text-right text-xs text-rose-600">各公益平台归属金额合计必须等于本次实际开票金额。</p>
              ) : null}
            </div>
          )}
        </div>
      </section>

      <section
        className="mt-5 overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_10px_30px_rgba(69,135,173,0.06)]"
        aria-labelledby="ticket-preview-heading"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-sky-100 bg-sky-50/50 px-5 py-4 sm:px-6">
          <div>
            <h2 id="ticket-preview-heading" className="text-base font-semibold text-slate-800">
              票据预览
            </h2>
            <p className="mt-1 text-xs text-slate-500">票据号码等字段将在实际开票后生成。</p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 text-sm text-slate-600">
            <span>本次实际开票金额</span>
            <span className="inline-flex h-9 min-w-40 items-center justify-end rounded-md border border-sky-100 bg-slate-50 px-3 font-semibold tabular-nums text-slate-700">
              {formatAmount(review.requestedAmount)}
            </span>
          </div>
        </div>
        <div className="overflow-x-auto p-4 sm:p-6">
          <InvoiceTicketPreview data={preview} />
        </div>
      </section>

      <InvoiceApplicantInformation
        requestId={requestId}
        applicantId={review.applicantId}
        applicantName={review.applicantName}
        applicantPhone={review.applicantPhone}
        applicantEmail={review.applicantEmail}
        mailingAddress={review.mailingAddress}
        remarks={review.remarks}
        className="mt-5"
      />

      <div className="sticky bottom-4 z-10 mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-sky-100 bg-white/95 px-5 py-4 shadow-[0_12px_36px_rgba(48,93,125,0.14)] backdrop-blur sm:px-6">
        <p className="text-xs text-slate-400">
          驳回后将释放当前{review.invoiceMethod === "order" ? "订单明细占用" : "流水预占"}并返回待确认；开票成功后将永久记录实际开票金额。
        </p>
        <div className="ml-auto flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={!canIssue || mutationIsPending}
            title={canIssue ? undefined : "只有财务人员或管理员可以驳回开票"}
            className="h-10 min-w-28 border-rose-200 bg-white text-rose-600 hover:bg-rose-50 hover:text-rose-700"
            onClick={() => rejectReviewMutation.mutate({ requestId })}
          >
            <Undo2 className="size-4" aria-hidden="true" />
            {rejectReviewMutation.isPending ? "驳回中..." : "驳回开票"}
          </Button>
          <Button
            type="button"
            disabled={!canIssue || mutationIsPending || !platformAllocationReady}
            title={!canIssue
              ? "只有财务人员或管理员可以确认开票"
              : !platformAllocationReady
                ? "公益平台归属金额合计必须等于本次开票金额"
                : undefined}
            onClick={() => markIssuedMutation.mutate({
              requestId,
              platformAllocations: buildPlatformAllocations(),
            })}
            className="h-10 min-w-28 bg-emerald-600 text-white shadow-sm hover:bg-emerald-700"
          >
            <CheckCircle2 className="size-4" aria-hidden="true" />
            {markIssuedMutation.isPending ? "提交中..." : "确认开票"}
          </Button>
        </div>
        {rejectReviewMutation.error || markIssuedMutation.error ? (
          <p className="w-full text-right text-xs text-rose-600">
            {rejectReviewMutation.error?.message || markIssuedMutation.error?.message}
          </p>
        ) : !canIssue ? (
          <p className="w-full text-right text-xs text-amber-600">当前账号无确认开票权限。</p>
        ) : null}
      </div>
    </section>
  );
}
