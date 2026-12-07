import { InvoiceTicketPreview, type InvoicePreviewData } from "./InvoicePreviewModal";
import { buildInvoiceTicketInformation, resolveInvoiceTicketIdentity, type InvoiceTicketIdentityInput } from "../lib/invoiceTicketInformation";
import { formatRmbUppercase } from "../lib/rmbUppercase";

type Invoice = Pick<InvoiceTicketIdentityInput, "ticketCodeSnapshot" | "reviewerModeSnapshot" |
  "customReviewerSnapshot" | "payeeSnapshot" | "reviewerAccount"> & {
  autoFillProjectInfoSnapshot: boolean;
  autoFillDonationDateSnapshot: boolean;
  invoiceMethod: string;
  recognitionProjectNames: string[];
  applicantName: string;
  title: string | null;
  taxNo: string | null;
  invoiceNo: string | null;
  invoicedAt: string | null;
  requestedAmount: number;
  invoiceAmount: number;
};

const shanghaiDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" });

type Props = {
  invoice: Invoice;
  donationDate: string;
  stage: "review" | "success" | "refund";
  currentReviewerAccount?: string | null;
  refundReviewer?: string | null;
  refundInvoiceNo?: string | null;
  line?: { donor: string; taxNo: string; amount: string; project: string };
};

export function InvoicePreviewSection({
  invoice, donationDate, stage, currentReviewerAccount, refundReviewer, refundInvoiceNo, line,
}: Props) {
  const pending = stage === "review";
  const refund = stage === "refund";
  const recordedDate = invoice.invoicedAt?.slice(0, 10) || (refund ? "xxxx-xx-xx" : "-");
  const invoiceDate = pending ? shanghaiDate.format(new Date()) : recordedDate;
  const amount = line ? line.amount : (
    pending || invoice.invoiceAmount <= 0 ? invoice.requestedAmount : invoice.invoiceAmount
  ).toFixed(2);
  const info = buildInvoiceTicketInformation({
    autoFillProjectInfo: invoice.autoFillProjectInfoSnapshot,
    autoFillDonationDate: !line && invoice.invoiceMethod !== "meituan" && invoice.autoFillDonationDateSnapshot,
    recognitionProjectNames: line ? [line.project] : invoice.recognitionProjectNames,
    donationDate,
  });
  const identity = resolveInvoiceTicketIdentity({
    ...invoice, currentReviewerAccount, legacyTicketCode: "xxxxxxxx",
    legacyReviewer: stage === "success" ? "已审核" : refundReviewer || "待审核",
    legacyPayee: invoice.applicantName,
  });
  const preview: InvoicePreviewData = {
    ...identity,
    payerName: (line ? line.donor : invoice.title) || "-",
    payerCreditCode: (line ? line.taxNo : invoice.taxNo) || "-",
    ticketNo: refund ? (line ? null : invoice.invoiceNo) || refundInvoiceNo || "-" : "-",
    verificationCode: refund ? "xxxxxx" : "-",
    invoiceDate,
    items: [{ projectCode: "997001", projectName: "公益性捐赠款", unit: "元", quantity: "1",
      standard: amount, amount, remarks: info.remarks }],
    amountUppercase: formatRmbUppercase(Number(amount)),
    amountLowercase: amount,
    otherInfo: info.otherInfo,
    receivingUnit: "北京市企业家环保基金会",
  };
  return (
    <section aria-label="票据预览" className={`invoice-preview-section-section ${refund ? "ui-mt-5-border-rose-100" : pending ? "ui-mt-5-border-sky-100" : "ui-border-sky-100"}`}>
      <div className={`invoice-preview-section-row ${refund ? "ui-border-rose-100-bg-rose-50-50" : "ui-border-sky-100-bg-sky-50-50"}`}>
        <div>
          <h2 className="section-title">票据预览</h2>
          {pending && <p className="invoice-applicant-information-p">票据号码等字段将在实际开票后生成。</p>}
          {stage === "success" && <p className="invoice-applicant-information-p">票面为仿真内容</p>}
        </div>
        {pending && !line && <div className="invoice-preview-section-row-flex">本次实际开票金额
          <span className="invoice-preview-section-label">
            {Number(amount).toLocaleString("zh-CN", { style: "currency", currency: "CNY" })}
          </span>
        </div>}
        {stage === "success" && <span className="invoice-preview-section-badge">查看真票</span>}
      </div>
      <div className="invoice-preview-section-frame">
        <InvoiceTicketPreview data={preview} maskIdentifiers={false} />
      </div>
    </section>
  );
}
