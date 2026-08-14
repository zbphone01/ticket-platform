import { ArrowLeft, CircleCheckBig } from "lucide-react";
import { Navigate, useNavigate, useParams } from "react-router";
import { InvoiceApplicantInformation } from "../components/InvoiceApplicantInformation";
import {
  InvoiceTicketPreview,
  type InvoicePreviewData,
} from "../components/InvoicePreviewModal";
import { Button } from "../components/ui/button";
import { formatOrderDonationDateRange } from "../lib/invoiceDonationDate";
import {
  buildInvoiceTicketInformation,
  resolveInvoiceTicketIdentity,
} from "../lib/invoiceTicketInformation";
import { formatRmbUppercase } from "../lib/rmbUppercase";
import { trpc } from "../providers/trpc";

function formatDonationDate(transactionTime: string | null | undefined) {
  return transactionTime?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] || "-";
}

export default function InvoiceSuccessPage() {
  const navigate = useNavigate();
  const { invoiceId } = useParams();
  const requestId = Number(invoiceId);
  const detailQuery = trpc.invoice.detail.useQuery(
    { id: requestId },
    { enabled: Number.isInteger(requestId) && requestId > 0 },
  );
  const invoice = detailQuery.data;

  if (!Number.isInteger(requestId) || requestId <= 0) {
    return <Navigate to="/invoices" replace />;
  }
  if (invoice?.status === "pending_confirmation") {
    return <Navigate to={invoice.invoiceMethod === "order"
      ? `/invoices/${requestId}/order-confirm`
      : `/invoices/${requestId}/confirm`} replace />;
  }
  if (invoice?.status === "pending_review" || invoice?.status === "invoicing") {
    return <Navigate to={`/invoices/${requestId}/review`} replace />;
  }
  if (invoice && invoice.status !== "invoice_success") {
    return <Navigate to="/invoices" replace />;
  }
  if (detailQuery.isLoading) {
    return <div className="py-16 text-center text-sm text-slate-500">正在加载开票成功信息...</div>;
  }
  if (detailQuery.error || !invoice) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700">
        开票成功信息加载失败：{detailQuery.error?.message || "开票申请不存在"}
      </div>
    );
  }

  const selectedFlow = invoice.invoiceMethod === "bank_flow"
    ? invoice.candidates.find((candidate) => candidate.isSelected)
    : undefined;
  const invoicedOrderAllocations = invoice.invoiceMethod === "order"
    ? invoice.orderAllocations.filter((allocation) => allocation.status === "invoiced")
    : [];
  const invoiceAmount = invoice.invoiceAmount > 0
    ? invoice.invoiceAmount
    : invoice.requestedAmount;
  const donationDate = invoice.invoiceMethod === "order"
    ? formatOrderDonationDateRange(invoicedOrderAllocations.map((allocation) => allocation.billDate))
    : formatDonationDate(selectedFlow?.transactionTime || invoice.selectedTransactionTime);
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
    legacyReviewer: "已审核",
    legacyPayee: invoice.applicantName,
  });
  const preview: InvoicePreviewData = {
    ticketCode: ticketIdentity.ticketCode,
    payerCreditCode: invoice.taxNo || "-",
    payerName: invoice.title || "-",
    ticketNo: invoice.invoiceNo || "-",
    verificationCode: "xxxxxx",
    invoiceDate: invoice.invoicedAt?.slice(0, 10) || "-",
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
    <section className="mx-auto max-w-[1280px]" aria-labelledby="invoice-success-title">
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
                id="invoice-success-title"
                className="text-xl font-semibold tracking-tight text-slate-900"
              >
                开票成功
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-2.5 py-1 text-xs font-medium text-green-700 ring-1 ring-inset ring-green-200">
                <CircleCheckBig className="size-3.5" aria-hidden="true" />
                开票成功
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-500">查看已开票票据和申请人信息。</p>
          </div>
        </div>
        <div className="rounded-lg border border-sky-100 bg-white px-3 py-2 text-xs text-slate-500 shadow-sm">
          请求单号：
          <span className="ml-1 font-mono font-medium text-slate-700">{invoice.requestNo}</span>
        </div>
      </div>

      <section
        className="overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_10px_30px_rgba(69,135,173,0.06)]"
        aria-labelledby="ticket-preview-heading"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-sky-100 bg-sky-50/50 px-5 py-4 sm:px-6">
          <div>
            <h2 id="ticket-preview-heading" className="text-base font-semibold text-slate-800">
              票据预览
            </h2>
            <p className="mt-1 text-xs text-slate-500">展示已记录的票据号码、开票日期和实际开票金额。</p>
          </div>
          <span className="inline-flex items-center rounded-full bg-sky-50 px-3 py-1.5 text-sm font-medium text-sky-700 ring-1 ring-inset ring-sky-200">
            查看真票
          </span>
        </div>
        <div className="overflow-x-auto p-4 sm:p-6">
          <InvoiceTicketPreview data={preview} maskIdentifiers={false} />
        </div>
      </section>

      <InvoiceApplicantInformation
        requestId={requestId}
        applicantId={invoice.applicantId}
        applicantName={invoice.applicantName}
        applicantPhone={invoice.applicantPhone}
        applicantEmail={invoice.applicantEmail}
        mailingAddress={invoice.mailingAddress}
        remarks={invoice.remarks}
        className="mt-5"
      />
    </section>
  );
}
