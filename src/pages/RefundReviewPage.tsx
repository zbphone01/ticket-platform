import { ArrowLeft, CheckCircle2, RotateCcw, ShieldCheck } from "lucide-react";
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
  const { refundId } = useParams();
  const requestId = Number(refundId);
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const detailQuery = trpc.refund.detail.useQuery(
    { id: requestId },
    { enabled: Number.isInteger(requestId) && requestId > 0 },
  );
  const approveMutation = trpc.refund.approve.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.refund.list.invalidate(),
        utils.refund.detail.invalidate({ id: requestId }),
        utils.invoice.list.invalidate(),
      ]);
    },
  });

  if (!Number.isInteger(requestId) || requestId <= 0) return <Navigate to="/refunds" replace />;
  if (detailQuery.isLoading) {
    return <div className="py-16 text-center text-sm text-slate-500">正在加载退款审核信息...</div>;
  }
  const refund = detailQuery.data;
  const invoice = refund?.invoice;
  if (detailQuery.error || !refund || !invoice) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700">
        审核信息加载失败：{detailQuery.error?.message || refund?.failureMessage || "尚未匹配到具体票据"}
      </div>
    );
  }

  const isCompleted = refund.status === "red_flushed";
  const canApprove = user?.role === "finance" || user?.role === "admin";
  const activeOrderAllocations = invoice.invoiceMethod === "order"
    ? invoice.orderAllocations.filter((allocation) => allocation.status === "invoiced")
    : [];
  const selectedFlow = invoice.invoiceMethod === "bank_flow"
    ? invoice.candidates.find((candidate) => candidate.isSelected)
    : undefined;
  const invoiceAmount = invoice.invoiceAmount > 0 ? invoice.invoiceAmount : invoice.requestedAmount;
  const donationDate = invoice.invoiceMethod === "order"
    ? formatOrderDonationDateRange(activeOrderAllocations.map((allocation) => allocation.billDate))
    : selectedFlow?.transactionTime.match(/^\d{4}-\d{2}-\d{2}/)?.[0] || "-";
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
    legacyReviewer: refund.reviewerAccount || "待审核",
    legacyPayee: invoice.applicantName,
  });
  const preview: InvoicePreviewData = {
    ticketCode: ticketIdentity.ticketCode,
    payerCreditCode: invoice.taxNo || "-",
    payerName: invoice.title || "-",
    ticketNo: invoice.invoiceNo || refund.invoiceNo || "-",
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
                isCompleted ? "bg-rose-50 text-rose-700 ring-rose-200" : "bg-amber-50 text-amber-700 ring-amber-200"
              }`}>
                {isCompleted ? <RotateCcw className="size-3.5" /> : <ShieldCheck className="size-3.5" />}
                {isCompleted ? "已红冲" : "待审核"}
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-500">审核通过将对票据号码 {refund.invoiceNo} 对应的整张票据进行模拟红冲。</p>
          </div>
        </div>
        <div className="rounded-lg border border-rose-100 bg-white px-3 py-2 text-xs text-slate-500 shadow-sm">
          退款申请 ID：<span className="ml-1 font-mono font-medium text-slate-700">{refund.id}</span>
        </div>
      </div>

      <section className="overflow-hidden rounded-2xl border border-rose-100 bg-white shadow-[0_10px_30px_rgba(190,70,90,0.07)]">
        <div className="border-b border-rose-100 bg-rose-50/50 px-5 py-4 sm:px-6">
          <h2 className="text-base font-semibold text-slate-800">开票申请信息</h2>
        </div>
        <dl className="grid gap-x-8 gap-y-4 p-5 text-sm sm:grid-cols-2 lg:grid-cols-4 sm:p-6">
          {[
            ["票据号码", invoice.invoiceNo || refund.invoiceNo || "-"],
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

      {invoice.invoiceMethod === "order" ? (
        <section className="mt-5 overflow-hidden rounded-2xl border border-rose-100 bg-white shadow-[0_10px_30px_rgba(190,70,90,0.07)]">
          <div className="border-b border-rose-100 bg-rose-50/50 px-5 py-4 sm:px-6">
            <h2 className="text-base font-semibold text-slate-800">整张票据订单明细</h2>
            <p className="mt-1 text-xs text-slate-500">以下全部订单将随整张票据一起红冲。</p>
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
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeOrderAllocations.map((allocation) => (
                  <tr key={allocation.id}>
                    <td className="px-5 py-3 font-mono text-xs text-slate-500">{allocation.billDetailId}</td>
                    <td className="px-5 py-3 text-xs text-slate-600">
                      {formatIdentifiers(allocation.identifiers).map((value) => <p key={value}>{value}</p>)}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-500">{allocation.billDate}</td>
                    <td className="px-5 py-3 text-slate-600">{allocation.descriptionFieldName}：{allocation.description}</td>
                    <td className="px-5 py-3 text-right font-semibold tabular-nums text-slate-800">{formatAmount(allocation.invoicedAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : selectedFlow ? (
        <section className="mt-5 rounded-2xl border border-rose-100 bg-white p-5 shadow-[0_10px_30px_rgba(190,70,90,0.07)] sm:p-6">
          <h2 className="text-base font-semibold text-slate-800">银行流水信息</h2>
          <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["银行", selectedFlow.bankName],
              ["流水号", selectedFlow.referenceNo],
              ["到账户名", selectedFlow.counterpartyName || "-"],
              ["到账时间", selectedFlow.transactionTime],
            ].map(([label, value]) => <div key={label}><dt className="text-xs text-slate-400">{label}</dt><dd className="mt-1 text-slate-700">{value}</dd></div>)}
          </dl>
        </section>
      ) : null}

      <section className="mt-5 overflow-hidden rounded-2xl border border-rose-100 bg-white shadow-[0_10px_30px_rgba(190,70,90,0.07)]">
        <div className="border-b border-rose-100 bg-rose-50/50 px-5 py-4 sm:px-6">
          <h2 className="text-base font-semibold text-slate-800">票据预览</h2>
        </div>
        <div className="overflow-x-auto p-4 sm:p-6">
          <InvoiceTicketPreview data={preview} maskIdentifiers={false} />
        </div>
      </section>

      <div className="sticky bottom-4 z-10 mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-rose-100 bg-white/95 px-5 py-4 shadow-[0_12px_36px_rgba(120,60,70,0.14)] backdrop-blur sm:px-6">
        <p className="text-xs text-slate-400">审核通过后整张票据显示为“已红冲”，原开票和订单分配记录继续保留。</p>
        {!isCompleted ? (
          <Button
            type="button"
            disabled={!canApprove || approveMutation.isPending}
            title={canApprove ? undefined : "只有财务人员或管理员可以审核退款红冲"}
            onClick={() => approveMutation.mutate({ requestId })}
            className="ml-auto h-10 min-w-32 bg-rose-600 text-white hover:bg-rose-700"
          >
            <CheckCircle2 className="size-4" aria-hidden="true" />
            {approveMutation.isPending ? "提交中..." : "审核通过"}
          </Button>
        ) : null}
        {approveMutation.error ? <p className="w-full text-right text-xs text-rose-600">{approveMutation.error.message}</p> : null}
      </div>
    </section>
  );
}
