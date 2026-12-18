import InvoiceStatusBadge from "../components/InvoiceStatusBadge";
import { ArrowLeft } from "lucide-react";
import { Link, Navigate, useParams } from "react-router";
import InvoiceDetailPageContent from "../components/InvoiceDetailPageContent";
import { Button } from "../components/ui/button";
import { formatOrderDonationDateRange } from "../lib/invoiceDonationDate";
import { trpc } from "../providers/trpc";

function formatDonationDate(transactionTime: string | null | undefined) {
  return transactionTime?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] || "-";
}

export default function InvoiceSuccessPage() {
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
    if (invoice.invoiceMethod === "gongyi_baobei") return <Navigate to={`/invoices/${requestId}/gongyi-baobei-confirm`} replace />;
    if (invoice.invoiceMethod === "bytedance") return <Navigate to={`/invoices/${requestId}/bytedance-confirm`} replace />;
    if (invoice.meituanLines) return <Navigate to={`/invoices/${requestId}/meituan-confirm`} replace />;
    return <Navigate to={invoice.invoiceMethod === "order"
      ? `/invoices/${requestId}/order-confirm`
      : `/invoices/${requestId}/confirm`} replace />;
  }
  if (invoice?.status === "pending_review" || invoice?.status === "invoicing") {
    return <Navigate to={`/invoices/${requestId}/review`} replace />;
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

  if (invoice.status !== "invoice_success") return <Navigate to="/invoices" replace />;

  const meituanLines = invoice.meituanLines;
  if (!meituanLines) {
    const selectedFlow = invoice.invoiceMethod === "bank_flow"
      ? invoice.candidates.find((candidate) => candidate.isSelected)
      : undefined;
    const donationDate = invoice.invoiceMethod === "gongyi_baobei" || invoice.invoiceMethod === "order" || invoice.invoiceMethod === "bytedance"
      ? formatOrderDonationDateRange(invoice.orderAllocations
        .filter((allocation) => allocation.status === "invoiced")
        .map((allocation) => allocation.billDate))
      : formatDonationDate(selectedFlow?.transactionTime || invoice.selectedTransactionTime);
    const title = invoice.invoiceMethod === "gongyi_baobei" ? "公益宝贝统计开票" : invoice.invoiceMethod === "bytedance" ? "字节统计开票"
      : invoice.invoiceMethod === "order" ? "订单明细开票" : "银行流水开票";

    return (
      <InvoiceDetailPageContent
        invoice={invoice}
        status={invoice.status}
        requestId={requestId}
        title={title}
        backTo="/invoices"
        backLabel="返回开票记录"
        donationDate={donationDate}
      />
    );
  }

  const batchUrl = "/invoices/" + requestId + "/success";

  return (
    <section aria-labelledby="invoice-success-title">
      <div className="invoice-flow-confirmation-row">
        <div className="page-heading">
          <Button asChild variant="ghost" size="icon" className="page-back-button">
            <Link to="/invoices" aria-label="返回开票记录">
              <ArrowLeft className="icon-small" aria-hidden="true" />
            </Link>
          </Button>
          <div className="page-heading-title-row">
            <h1 id="invoice-success-title" className="page-title">
              美团统计开票
            </h1>
            <InvoiceStatusBadge status={invoice.status} />
          </div>
        </div>
        <div className="invoice-flow-confirmation-container-rounded-lg">
          请求单号：
          <span className="invoice-flow-confirmation-label-ml-1">{invoice.requestNo}</span>
        </div>
      </div>

      <section
        className="invoice-applicant-information-section meituan-invoice-results-frame"
        aria-label="美团开票明细"
      >
        <table className="invoice-review-table meituan-invoice-results-table">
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
                开票金额
              </th>
              <th scope="col" className="table-cell">
                纳税人识别号
              </th>
              <th scope="col" className="table-cell">
                项目
              </th>
              <th scope="col" className="table-cell text-center">
                状态
              </th>
            </tr>
          </thead>
          <tbody className="ui-divide-y-divide-slate-100">
            {meituanLines.map((line) => (
              <tr
                key={line.invoiceId}
                className="relative ui-text-slate-600 hover:bg-sky-50 focus-within:bg-sky-50"
              >
                <td className="table-cell-id table-cell whitespace-normal">
                  <Link
                    to={`${batchUrl}/meituan/${encodeURIComponent(line.invoiceId)}`}
                    aria-label={`查看美团发票 ${line.invoiceId} 的票据详情`}
                    className="invoice-success-link"
                  >
                    {line.invoiceId}
                  </Link>
                </td>
                <td className="table-cell-id table-cell whitespace-pre-line">
                  {line.storeIds.join("\n") || "-"}
                </td>
                <td className="table-name table-cell">{line.donor || "-"}</td>
                <td className="table-value table-cell">¥{line.amount}</td>
                <td className="table-cell-id table-cell whitespace-normal">{line.taxNo || "-"}</td>
                <td className="table-cell">{line.project || "-"}</td>
                <td className="table-cell whitespace-nowrap text-center text-xs text-green-700">开票成功</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </section>
  );
}
