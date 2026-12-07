import { Navigate, useParams } from "react-router";
import InvoiceDetailPageContent from "../components/InvoiceDetailPageContent";
import { useAuth } from "../hooks/useAuth";
import { trpc } from "../providers/trpc";

export default function MeituanInvoiceDetailPage() {
  const { invoiceId, meituanId } = useParams();
  const requestId = Number(invoiceId);
  const valid = Number.isSafeInteger(requestId) && requestId > 0;
  const { user } = useAuth();
  const detail = trpc.invoice.detail.useQuery({ id: requestId }, { enabled: valid });

  if (!valid) return <Navigate to="/invoices" replace />;
  if (detail.isLoading) return <p className="feedback-loading">正在加载美团票据…</p>;

  const invoice = detail.data;
  if (detail.error || !invoice?.meituanLines) {
    return (
      <p role="alert" className="feedback-error">
        美团票据加载失败
      </p>
    );
  }

  const base = "/invoices/" + requestId;
  if (invoice.status === "pending_confirmation") return <Navigate to={base + "/meituan-confirm"} replace />;
  if (invoice.status !== "pending_review" && invoice.status !== "invoice_success") {
    return <Navigate to="/invoices" replace />;
  }

  const pending = invoice.status === "pending_review";
  const batchUrl = base + (pending ? "/meituan-review" : "/success");
  const line = invoice.meituanLines.find(
    (item) => item.invoiceId === meituanId && !item.reason && !item.excluded,
  );
  if (!line) return <Navigate to={batchUrl} replace />;

  const canIssue = user?.role === "finance" || user?.role === "admin";
  return (
    <InvoiceDetailPageContent
      invoice={invoice}
      status={invoice.status}
      requestId={requestId}
      title="美团统计开票"
      backTo={batchUrl}
      backLabel={pending ? "返回美团待审核明细" : "返回美团发票列表"}
      line={line}
      donationDate="-"
      currentReviewerAccount={pending && canIssue ? user?.username : null}
    />
  );
}
