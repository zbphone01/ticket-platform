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
    if (invoice.meituanLines) return <Navigate to={`/invoices/${requestId}/meituan-confirm`} replace />;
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
    return <div className="feedback-loading">正在加载开票成功信息...</div>;
  }
  if (detailQuery.error || !invoice) {
    return (
      <div className="feedback-error">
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
  const layoutClass = line ? "ui-mx-auto-max-w-5xl" : "ui-mx-auto-max-w--1280px";

  return (
    <section className={showList ? "page-horizontal-scroll" : layoutClass} aria-labelledby="invoice-success-title">
      <div className="invoice-flow-confirmation-row">
        <div className="page-heading">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="page-back-button"
            onClick={() => navigate(line ? batchUrl : "/invoices")}
            aria-label={line ? "返回美团发票列表" : "返回开票记录"}
          >
            <ArrowLeft className="icon-small" aria-hidden="true" />
          </Button>
          <div className="page-heading-title-row">
            <h1
              id="invoice-success-title"
              className="page-title"
            >
              开票成功
            </h1>
            <span className="invoice-success-badge">
              <CircleCheckBig className="ui-size-3-5" aria-hidden="true" />
              开票成功
            </span>
          </div>
          <p className="page-heading-description">
            {showList ? "本页所列为本次开票请求的票据列表，点击可查看票据详情" : "查看已开票票据和申请人信息。"}
          </p>
        </div>
        <div className="invoice-flow-confirmation-container-rounded-lg">
          请求单号：
          <span className="invoice-flow-confirmation-label-ml-1">{invoice.requestNo}</span>
        </div>
      </div>

      {showList && invoice.meituanLines ? (
        <section className="invoice-success-section" aria-label="美团开票明细">
          <table className="detail-table business-list-table">
            <thead className="table-heading"><tr>
              <th scope="col" className="detail-heading-cell min-w-[125px]">美团发票ID</th>
              <th scope="col" className="detail-heading-cell min-w-[80px]">门店ID</th>
              <th scope="col" className="detail-heading-cell min-w-[125px]">捐款人/单位</th>
              <th scope="col" className="detail-heading-cell min-w-[100px]">开票金额</th>
              <th scope="col" className="detail-heading-cell min-w-[125px]">纳税人识别号</th>
              <th scope="col" className="detail-heading-cell min-w-[125px]">项目</th>
              <th scope="col" className="detail-heading-cell min-w-[80px]">状态</th>
            </tr></thead>
            <tbody>{invoice.meituanLines.map(line => (
              <tr key={line.invoiceId} className="invoice-success-tr">
                <td className="detail-cell text-xs [overflow-wrap:anywhere]">
                  <Link to={`${batchUrl}/meituan/${encodeURIComponent(line.invoiceId)}`}
                    aria-label={`查看美团发票 ${line.invoiceId} 的票据详情`}
                    className="invoice-success-link">
                    {line.invoiceId}
                  </Link>
                </td>
                <td className="detail-cell-multiline">{line.storeIds.join("\n") || "-"}</td>
                <td className="detail-cell">{line.donor || "-"}</td>
                <td className="table-value detail-cell">¥{line.amount}</td>
                <td className="detail-cell text-xs [overflow-wrap:anywhere]">{line.taxNo || "-"}</td>
                <td className="detail-cell">{line.project || "-"}</td>
                <td className="invoice-success-td-whitespace-nowrap text-xs">开票成功</td>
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
        className="ui-mt-5"
      />}
    </section>
  );
}
