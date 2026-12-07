import type { ComponentProps } from "react";
import { ArrowLeft } from "lucide-react";
import { Link } from "react-router";
import { InvoiceApplicantInformation } from "./InvoiceApplicantInformation";
import { InvoicePreviewSection } from "./InvoicePreviewSection";
import InvoiceStatusBadge from "./InvoiceStatusBadge";
import { Button } from "./ui/button";

type PreviewProps = ComponentProps<typeof InvoicePreviewSection>;
type ApplicantProps = ComponentProps<typeof InvoiceApplicantInformation>;

type Props = {
  invoice: PreviewProps["invoice"] & Omit<ApplicantProps, "requestId" | "className"> & {
    requestNo: string;
  };
  status: "pending_review" | "invoice_success";
  requestId: number;
  title: string;
  backTo: string;
  backLabel: string;
  donationDate: string;
  line?: PreviewProps["line"];
  currentReviewerAccount?: string | null;
};

export default function InvoiceDetailPageContent({
  invoice, status, requestId, title, backTo, backLabel, donationDate, line, currentReviewerAccount,
}: Props) {
  const pending = status === "pending_review";

  return (
    <section className="ui-mx-auto-max-w--1280px" aria-labelledby="invoice-detail-title">
      <header className="invoice-flow-confirmation-row">
        <div className="page-heading">
          <Button asChild variant="ghost" size="icon" className="page-back-button">
            <Link to={backTo} aria-label={backLabel}>
              <ArrowLeft className="icon-small" aria-hidden="true" />
            </Link>
          </Button>
          <div className="page-heading-title-row">
            <h1 id="invoice-detail-title" className="page-title">{title}</h1>
            <InvoiceStatusBadge status={status} />
          </div>
        </div>
        <div className="invoice-flow-confirmation-container-rounded-lg">
          请求单号：
          <span className="invoice-flow-confirmation-label-ml-1">{invoice.requestNo}</span>
        </div>
      </header>
      <InvoicePreviewSection
        stage={pending ? "review" : "success"}
        invoice={invoice}
        line={line}
        donationDate={donationDate}
        currentReviewerAccount={currentReviewerAccount}
      />
      {!pending && (
        <InvoiceApplicantInformation
          requestId={requestId}
          applicantId={invoice.applicantId}
          applicantName={invoice.applicantName}
          applicantPhone={invoice.applicantPhone}
          applicantEmail={invoice.applicantEmail}
          mailingAddress={invoice.mailingAddress}
          remarks={invoice.remarks}
          className="ui-mt-5"
        />
      )}
    </section>
  );
}
