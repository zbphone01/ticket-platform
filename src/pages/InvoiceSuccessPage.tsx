import { ArrowLeft, CircleCheckBig } from "lucide-react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { InvoiceApplicantInformation } from "../components/InvoiceApplicantInformation";
import { InvoicePreviewSection } from "../components/InvoicePreviewSection";
import { Button } from "../components/ui/button";
import { formatOrderDonationDateRange } from "../lib/invoiceDonationDate";
import { trpc } from "../providers/trpc";

function formatDonationDate(transactionTime: string | null | undefined) {
  return transactionTime?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] || "-";
}

export default function InvoiceSuccessPage() {
  const navigate = useNavigate();
  const { invoiceId, meituanId } = useParams();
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
  const donationDate = invoice.invoiceMethod === "order"
    ? formatOrderDonationDateRange(invoicedOrderAllocations.map((allocation) => allocation.billDate))
    : formatDonationDate(selectedFlow?.transactionTime || invoice.selectedTransactionTime);

  const line = invoice.meituanLines?.find(item => item.invoiceId === meituanId);
  const batchUrl = `/invoices/${requestId}/success`;
  if (meituanId && !line) return <Navigate to={batchUrl} replace />;
  const showList = Boolean(invoice.meituanLines && !line);

  return (
    <section className="mx-auto max-w-[1280px]" aria-labelledby="invoice-success-title">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="rounded-lg text-slate-500 hover:bg-white hover:text-sky-700"
            onClick={() => navigate(line ? batchUrl : "/invoices")}
            aria-label={line ? "返回美团发票列表" : "返回开票记录"}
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
            <p className="mt-1 text-sm text-slate-500">
              {showList ? "本页所列为本次开票请求的票据列表，点击可查看票据详情" : "查看已开票票据和申请人信息。"}
            </p>
          </div>
        </div>
        <div className="rounded-lg border border-sky-100 bg-white px-3 py-2 text-xs text-slate-500 shadow-sm">
          请求单号：
          <span className="ml-1 font-mono font-medium text-slate-700">{invoice.requestNo}</span>
        </div>
      </div>

      {showList && invoice.meituanLines ? (
        <section className="overflow-x-auto rounded-2xl border border-sky-100 bg-white" aria-label="美团开票明细">
          <table className="w-full text-left text-sm">
            <thead className="bg-sky-50 text-slate-600"><tr>
              {["美团发票ID", "门店ID", "捐款人/单位", "开票金额", "纳税人识别号", "项目", "状态"].map(label =>
                <th key={label} scope="col" className="whitespace-nowrap px-4 py-3">{label}</th>)}
            </tr></thead>
            <tbody>{invoice.meituanLines.map(line => (
              <tr key={line.invoiceId} className="relative border-t border-sky-100 hover:bg-sky-50 focus-within:bg-sky-50">
                <td className="px-4 py-3">
                  <Link to={`${batchUrl}/meituan/${encodeURIComponent(line.invoiceId)}`}
                    aria-label={`查看美团发票 ${line.invoiceId} 的票据详情`}
                    className="after:absolute after:inset-0 focus-visible:outline-sky-600">
                    {line.invoiceId}
                  </Link>
                </td>
                <td className="whitespace-pre-line px-4 py-3">{line.storeIds.join("\n") || "-"}</td>
                <td className="px-4 py-3">{line.donor || "-"}</td>
                <td className="px-4 py-3 tabular-nums">¥{line.amount}</td>
                <td className="px-4 py-3">{line.taxNo || "-"}</td>
                <td className="px-4 py-3">{line.project || "-"}</td>
                <td className="whitespace-nowrap px-4 py-3 text-green-700">开票成功</td>
              </tr>
            ))}</tbody>
          </table>
        </section>
      ) : (
      <InvoicePreviewSection stage="success" invoice={invoice} line={line} donationDate={donationDate} />
      )}



      {!showList && <InvoiceApplicantInformation
        requestId={requestId}
        applicantId={invoice.applicantId}
        applicantName={invoice.applicantName}
        applicantPhone={invoice.applicantPhone}
        applicantEmail={invoice.applicantEmail}
        mailingAddress={invoice.mailingAddress}
        remarks={invoice.remarks}
        className="mt-5"
      />}
    </section>
  );
}
