import { ArrowLeft, CheckCircle2, RotateCcw, ShieldCheck, XCircle } from "lucide-react";
import { useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { InvoiceTicketPreview, type InvoicePreviewData } from "../components/InvoicePreviewModal";
import { Button } from "../components/ui/button";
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
    return <div className="py-16 text-center text-sm text-slate-500">正在加载退款审核信息...</div>;
  }
  const result = detailQuery.data;
  const invoice = result?.invoice;
  if (detailQuery.error || !result || !invoice) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700">
        审核信息加载失败：{detailQuery.error?.message || "尚未匹配到具体票据"}
      </div>
    );
  }

  const isRedFlushed = result.status === "red_flushed";
  const isRejected = result.status === "rejected";
  const isCompleted = isRedFlushed || isRejected;
  const canApprove = user?.role === "finance" || user?.role === "admin";
  const activeOrderAllocations = invoice.orderAllocations.filter((allocation) => allocation.status === "invoiced");
  const invoiceAmount = invoice.invoiceAmount > 0 ? invoice.invoiceAmount : invoice.requestedAmount;
  const donationDate = formatOrderDonationDateRange(activeOrderAllocations.map((allocation) => allocation.billDate));
  const ticketInformation = buildInvoiceTicketInformation({
    autoFillProjectInfo: invoice.autoFillProjectInfoSnapshot,
    autoFillDonationDate: invoice.autoFillDonationDateSnapshot,
    recognitionProjectNames: invoice.recognitionProjectNames,
    donationDate,
  });
  const ticketIdentity = resolveInvoiceTicketIdentity({
    ticketCodeSnapshot: invoice.ticketCodeSnapshot,
    reviewerModeSnapshot: invoice.reviewerModeSnapshot,
    customReviewerSnapshot: invoice.customReviewerSnapshot,
    payeeSnapshot: invoice.payeeSnapshot,
    reviewerAccount: invoice.reviewerAccount,
    legacyTicketCode: "xxxxxxxx",
    legacyReviewer: result.reviewerAccount || "待审核",
    legacyPayee: invoice.applicantName,
  });
  const preview: InvoicePreviewData = {
    ticketCode: ticketIdentity.ticketCode,
    payerCreditCode: invoice.taxNo || "-",
    payerName: invoice.title || "-",
    ticketNo: invoice.invoiceNo || result.invoiceNo || "-",
    verificationCode: "xxxxxx",
    invoiceDate: invoice.invoicedAt?.slice(0, 10) || "xxxx-xx-xx",
    items: [{
      projectCode: "997001",
      projectName: "公益性捐赠款",
      unit: "元",
      quantity: "1",
      standard: invoiceAmount.toFixed(2),
      amount: invoiceAmount.toFixed(2),
      remarks: ticketInformation.remarks,
    }],
    amountUppercase: formatRmbUppercase(invoiceAmount),
    amountLowercase: invoiceAmount.toFixed(2),
    otherInfo: ticketInformation.otherInfo,
    receivingUnit: "北京市企业家环保基金会",
    reviewer: ticketIdentity.reviewer,
    payee: ticketIdentity.payee,
  };

  return (
    <section className="mx-auto max-w-[1280px]" aria-labelledby="refund-review-title">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button type="button" variant="ghost" size="icon" className="rounded-lg text-slate-500 hover:bg-white hover:text-rose-700" onClick={() => navigate("/refunds")} aria-label="返回退款红冲列表">
            <ArrowLeft className="size-4" />
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 id="refund-review-title" className="text-xl font-semibold tracking-tight text-slate-900">退款红冲审核</h1>
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${
                isRedFlushed ? "bg-rose-50 text-rose-700 ring-rose-200" : isRejected ? "bg-slate-100 text-slate-600 ring-slate-200" : "bg-amber-50 text-amber-700 ring-amber-200"
              }`}>
                {isRedFlushed ? <RotateCcw className="size-3.5" /> : isRejected ? <XCircle className="size-3.5" /> : <ShieldCheck className="size-3.5" />}
                {isRedFlushed ? "已红冲" : isRejected ? "已驳回" : "待审核"}
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-500">{isRejected ? `票据 ${result.invoiceNo} 已由人工驳回，未执行任何红冲或占用变更。` : `审核通过将红冲票据 ${result.invoiceNo}；实际退款订单继续占用，未退款订单释放占用并按正常开票流程重新校验。`}</p>
          </div>
        </div>
        <div className="rounded-lg border border-rose-100 bg-white px-3 py-2 text-xs text-slate-500 shadow-sm">
          红冲结果 ID：<span className="ml-1 font-mono font-medium text-slate-700">{result.id}</span>
        </div>
      </div>

      <section className="overflow-hidden rounded-2xl border border-rose-100 bg-white shadow-[0_10px_30px_rgba(190,70,90,0.07)]">
        <div className="border-b border-rose-100 bg-rose-50/50 px-5 py-4 sm:px-6">
          <h2 className="text-base font-semibold text-slate-800">开票申请信息</h2>
        </div>
        <dl className="grid gap-x-8 gap-y-4 p-5 text-sm sm:grid-cols-2 lg:grid-cols-4 sm:p-6">
          {[
            ["票据号码", invoice.invoiceNo || result.invoiceNo || "-"],
            ["开票方式", invoice.invoiceMethod === "order" ? "订单开票" : "流水开票"],
            ["开票金额", formatAmount(invoiceAmount)],
            ["票据抬头", invoice.title || "-"],
            ["统一社会信用代码", invoice.taxNo || "-"],
            ["申请人", invoice.applicantName],
            ["申请人手机号", invoice.applicantPhone || "-"],
            ["备注", invoice.remarks || "-"],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-slate-400">{label}</dt>
              <dd className="mt-1 break-words text-slate-700">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="mt-5 overflow-hidden rounded-2xl border border-rose-100 bg-white shadow-[0_10px_30px_rgba(190,70,90,0.07)]">
          <div className="border-b border-rose-100 bg-rose-50/50 px-5 py-4 sm:px-6">
            <h2 className="text-base font-semibold text-slate-800">整张票据订单处理</h2>
            <p className="mt-1 text-xs text-slate-500">{isRejected ? "该结果已驳回，以下仅保留当时的匹配范围，所有订单继续保持原开票占用。" : "退款订单保留 refunded 占用；未退款订单红冲后删除占用，可在24个月有效期和其他开票规则内再次申请。"}</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-3">明细ID</th>
                  <th className="px-5 py-3">订单号</th>
                  <th className="px-5 py-3">订单日期</th>
                  <th className="px-5 py-3">认账字段</th>
                  <th className="px-5 py-3 text-right">开票金额</th>
                  <th className="px-5 py-3">审核处理</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeOrderAllocations.map((allocation) => {
                  const isRefundedOrder = result.refundOrders.some((order) => (
                    order.sourceType === allocation.sourceType && order.billDetailId === allocation.billDetailId
                  ));
                  return <tr key={allocation.id}>
                    <td className="px-5 py-3 font-mono text-xs text-slate-500">{allocation.billDetailId}</td>
                    <td className="px-5 py-3 text-xs text-slate-600">
                      {formatIdentifiers(allocation.identifiers).map((value) => <p key={value}>{value}</p>)}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-500">{allocation.billDate}</td>
                    <td className="px-5 py-3 text-slate-600">{allocation.descriptionFieldName}：{allocation.description}</td>
                    <td className="px-5 py-3 text-right font-semibold tabular-nums text-slate-800">{formatAmount(allocation.invoicedAmount)}</td>
                    <td className="px-5 py-3"><span className={`rounded-full px-2 py-1 text-xs ${isRejected ? "bg-slate-100 text-slate-600" : isRefundedOrder ? "bg-rose-50 text-rose-700" : "bg-sky-50 text-sky-700"}`}>{isRejected ? "已驳回，保持原占用" : isRefundedOrder ? "通过后禁止再开票" : "通过后释放开票占用"}</span></td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
      </section>

      <section className="mt-5 overflow-hidden rounded-2xl border border-rose-100 bg-white shadow-[0_10px_30px_rgba(190,70,90,0.07)]">
        <div className="border-b border-rose-100 bg-rose-50/50 px-5 py-4 sm:px-6">
          <h2 className="text-base font-semibold text-slate-800">票据预览</h2>
        </div>
        <div className="overflow-x-auto p-4 sm:p-6">
          <InvoiceTicketPreview data={preview} maskIdentifiers={false} />
        </div>
      </section>

      <div className="sticky bottom-4 z-10 mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-rose-100 bg-white/95 px-5 py-4 shadow-[0_12px_36px_rgba(120,60,70,0.14)] backdrop-blur sm:px-6">
        <p className="text-xs text-slate-400">{isRejected ? "该票据已驳回，未执行红冲，也未修改任何订单占用。" : "审核通过后保留原开票及分配历史；只删除未退款订单的 invoice_order_claims 占用记录。"}</p>
        {!isCompleted ? (
          <div className="ml-auto flex items-center gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={!canApprove || approveMutation.isPending || rejectMutation.isPending}
              title={canApprove ? undefined : "只有财务人员或管理员可以审核退款红冲"}
              onClick={() => setShowRejectConfirmation(true)}
              className="h-10 min-w-28 border-slate-200 text-slate-600 hover:bg-slate-50"
            >
              <XCircle className="size-4" aria-hidden="true" />驳回
            </Button>
            <Button
              type="button"
              disabled={!canApprove || approveMutation.isPending || rejectMutation.isPending}
              title={canApprove ? undefined : "只有财务人员或管理员可以审核退款红冲"}
              onClick={() => approveMutation.mutate({ resultId })}
              className="h-10 min-w-32 bg-rose-600 text-white hover:bg-rose-700"
            >
              <CheckCircle2 className="size-4" aria-hidden="true" />
              {approveMutation.isPending ? "提交中..." : "审核通过"}
            </Button>
          </div>
        ) : null}
        {approveMutation.error ? <p className="w-full text-right text-xs text-rose-600">{approveMutation.error.message}</p> : null}
        {rejectMutation.error ? <p className="w-full text-right text-xs text-rose-600">{rejectMutation.error.message}</p> : null}
      </div>

      {showRejectConfirmation ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 px-4" role="alertdialog" aria-modal="true" aria-labelledby="refund-reject-title">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <span className="flex size-11 items-center justify-center rounded-full bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200"><XCircle className="size-5" /></span>
            <h2 id="refund-reject-title" className="mt-4 text-lg font-semibold text-slate-900">确认驳回该票据？</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">驳回后票据 {result.invoiceNo} 不会执行红冲，订单占用保持不变；本次匹配和驳回操作会保留审计记录。</p>
            <div className="mt-6 flex justify-end gap-3">
              <Button type="button" variant="outline" disabled={rejectMutation.isPending} onClick={() => setShowRejectConfirmation(false)}>取消</Button>
              <Button type="button" disabled={rejectMutation.isPending} className="bg-slate-700 text-white hover:bg-slate-800" onClick={() => rejectMutation.mutate({ resultId })}>{rejectMutation.isPending ? "驳回中..." : "确认驳回"}</Button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
