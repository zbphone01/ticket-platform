import { InvoiceTicketPreview, type InvoicePreviewData } from "./InvoicePreviewModal";
import { buildInvoiceTicketInformation, resolveInvoiceTicketIdentity, type InvoiceTicketIdentityInput } from "../lib/invoiceTicketInformation";
import { formatRmbUppercase } from "../lib/rmbUppercase";

type Invoice = Pick<InvoiceTicketIdentityInput, "ticketCodeSnapshot" | "reviewerModeSnapshot" |
  "customReviewerSnapshot" | "payeeSnapshot" | "reviewerAccount"> & {
  autoFillProjectInfoSnapshot: boolean;
  autoFillDonationDateSnapshot: boolean;
  recognitionProjectNames: string[];
  applicantName: string;
  title: string | null;
  taxNo: string | null;
  invoiceNo: string | null;
  invoicedAt: string | null;
  requestedAmount: number;
  invoiceAmount: number;
};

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
  const amount = line ? line.amount : (
    pending || invoice.invoiceAmount <= 0 ? invoice.requestedAmount : invoice.invoiceAmount
  ).toFixed(2);
  const info = buildInvoiceTicketInformation({
    autoFillProjectInfo: invoice.autoFillProjectInfoSnapshot,
    autoFillDonationDate: invoice.autoFillDonationDateSnapshot,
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
    ticketNo: pending ? "xxxxxxxxxx" : (line ? null : invoice.invoiceNo) || refundInvoiceNo || "-",
    verificationCode: "xxxxxx",
    invoiceDate: pending ? "xxxx-xx-xx" : invoice.invoicedAt?.slice(0, 10) || (refund ? "xxxx-xx-xx" : "-"),
    items: [{ projectCode: "997001", projectName: "公益性捐赠款", unit: "元", quantity: "1",
      standard: amount, amount, remarks: info.remarks }],
    amountUppercase: formatRmbUppercase(Number(amount)),
    amountLowercase: amount,
    otherInfo: info.otherInfo,
    receivingUnit: "北京市企业家环保基金会",
  };
  return (
    <section aria-label="票据预览" className={`overflow-hidden rounded-2xl border bg-white shadow-sm ${refund ? "mt-5 border-rose-100" : pending ? "mt-5 border-sky-100" : "border-sky-100"}`}>
      <div className={`flex flex-wrap items-center justify-between gap-4 border-b px-5 py-4 sm:px-6 ${refund ? "border-rose-100 bg-rose-50/50" : "border-sky-100 bg-sky-50/50"}`}>
        <div>
          <h2 className="text-base font-semibold text-slate-800">票据预览</h2>
          {!refund && <p className="mt-1 text-xs text-slate-500">{pending ? "票据号码等字段将在实际开票后生成。" : "展示已记录的票据号码、开票日期和实际开票金额。"}</p>}
        </div>
        {pending && <div className="flex items-center gap-2 text-sm text-slate-600">本次实际开票金额
          <span className="rounded-md border border-sky-100 bg-slate-50 px-3 py-2 font-semibold">
            {Number(amount).toLocaleString("zh-CN", { style: "currency", currency: "CNY" })}
          </span>
        </div>}
        {stage === "success" && <span className="rounded-full bg-sky-50 px-3 py-1.5 text-sm font-medium text-sky-700">查看真票</span>}
      </div>
      <div className="overflow-x-auto p-4 sm:p-6">
        <InvoiceTicketPreview data={preview} maskIdentifiers={pending} />
      </div>
    </section>
  );
}
