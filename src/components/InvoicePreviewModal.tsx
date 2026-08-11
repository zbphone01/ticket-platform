import { useEffect } from "react";
import { X } from "lucide-react";

export type InvoicePreviewItem = {
  projectCode: string;
  projectName: string;
  unit: string;
  quantity: string;
  standard: string;
  amount: string;
  remarks: string;
};

export type InvoicePreviewData = {
  ticketCode: string;
  payerCreditCode: string;
  payerName: string;
  ticketNo: string;
  verificationCode: string;
  invoiceDate: string;
  items: InvoicePreviewItem[];
  amountUppercase: string;
  amountLowercase: string;
  otherInfo: string;
  receivingUnit: string;
  reviewer: string;
  payee: string;
};

type InvoicePreviewModalProps = {
  data: InvoicePreviewData;
  onClose: () => void;
};

const detailColumns: Array<{
  key: keyof InvoicePreviewItem;
  label: string;
  align?: "center" | "right";
}> = [
  { key: "projectCode", label: "项目编码" },
  { key: "projectName", label: "项目名称" },
  { key: "unit", label: "单位", align: "center" },
  { key: "quantity", label: "数量", align: "center" },
  { key: "standard", label: "标准", align: "right" },
  { key: "amount", label: "金额（元）", align: "right" },
  { key: "remarks", label: "备注" },
];

const columnGridClass =
  "grid-cols-[90px_minmax(220px,1fr)_70px_70px_100px_130px_minmax(220px,1fr)]";

function maskInvoiceIdentifier(value: string) {
  return value.replace(/[a-zA-Z0-9]/g, "x");
}

export function InvoiceTicketPreview({
  data,
  maskIdentifiers = true,
}: {
  data: InvoicePreviewData;
  maskIdentifiers?: boolean;
}) {
  const displayIdentifier = (value: string) => maskIdentifiers ? maskInvoiceIdentifier(value) : value;
  return (
    <div className="min-w-[920px] font-serif text-[13px] text-[#2f2722]">
      <div className="grid grid-cols-2 gap-10 px-1 pb-2 leading-5">
        <dl>
          <div className="flex gap-1">
            <dt className="text-[#a75f3b]">票据代码：</dt>
            <dd className="tabular-nums">{displayIdentifier(data.ticketCode)}</dd>
          </div>
          <div className="flex gap-1">
            <dt className="text-[#a75f3b]">交款人统一社会信用代码：</dt>
            <dd>{data.payerCreditCode}</dd>
          </div>
          <div className="flex gap-1">
            <dt className="text-[#a75f3b]">交款人：</dt>
            <dd>{data.payerName}</dd>
          </div>
        </dl>
        <dl className="min-w-[280px] justify-self-end">
          <div className="flex gap-1">
            <dt className="text-[#a75f3b]">票据号码：</dt>
            <dd className="tabular-nums">{displayIdentifier(data.ticketNo)}</dd>
          </div>
          <div className="flex gap-1">
            <dt className="text-[#a75f3b]">校验码：</dt>
            <dd>{displayIdentifier(data.verificationCode)}</dd>
          </div>
          <div className="flex gap-1">
            <dt className="text-[#a75f3b]">开票日期：</dt>
            <dd className="tabular-nums">{displayIdentifier(data.invoiceDate)}</dd>
          </div>
        </dl>
      </div>

      <div className="overflow-hidden border-2 border-[#b67855] bg-[#fffdf9] shadow-[0_8px_24px_rgba(110,72,47,0.08)]">
        <div className={`grid ${columnGridClass} bg-[#fffaf4] text-center text-[#a75f3b]`}>
          {detailColumns.map((column, index) => (
            <div
              className={`border-b border-[#c98c68] px-2 py-2 font-medium ${
                index < detailColumns.length - 1 ? "border-r" : ""
              }`}
              key={column.key}
            >
              {column.label}
            </div>
          ))}
        </div>

        <div className={`grid min-h-[190px] ${columnGridClass}`}>
          {detailColumns.map((column, index) => (
            <div
              className={index < detailColumns.length - 1 ? "border-r border-[#c98c68]" : ""}
              key={column.key}
            >
              {data.items.map((item, rowIndex) => (
                <div
                  className={`px-2 py-2 ${
                    column.align === "center" ? "text-center" : ""
                  } ${column.align === "right" ? "text-right tabular-nums" : ""} ${
                    column.key === "remarks" ? "break-all whitespace-normal leading-5" : ""
                  }`}
                  key={`${rowIndex}-${column.key}`}
                >
                  {item[column.key]}
                </div>
              ))}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-2 border-t border-[#c98c68]">
          <div className="flex items-center gap-3 px-3 py-2">
            <span className="shrink-0 text-[#a75f3b]">金额合计（大写）</span>
            <span className="text-base">{data.amountUppercase}</span>
          </div>
          <div className="flex items-center justify-center gap-2 px-3 py-2">
            <span className="text-[#a75f3b]">（小写）</span>
            <span className="text-base tabular-nums">{data.amountLowercase}</span>
          </div>
        </div>

        <div className="grid min-h-[150px] grid-cols-[56px_1fr] border-t border-[#c98c68]">
          <div className="flex flex-col items-center justify-center gap-1 text-[#a75f3b]">
            {"其他信息".split("").map((character) => (
              <span key={character}>{character}</span>
            ))}
          </div>
          <div className="whitespace-pre-line px-5 py-3">{data.otherInfo}</div>
        </div>
      </div>

      <div className="grid grid-cols-[1.5fr_0.8fr_0.6fr] gap-8 px-1 pt-2">
        <div>
          <span className="text-[#a75f3b]">收款单位（章）：</span>
          {data.receivingUnit}
        </div>
        <div>
          <span className="text-[#a75f3b]">复核人：</span>
          {data.reviewer}
        </div>
        <div>
          <span className="text-[#a75f3b]">收款人：</span>
          {data.payee}
        </div>
      </div>
    </div>
  );
}

export default function InvoicePreviewModal({
  data,
  onClose,
}: InvoicePreviewModalProps) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <section
        aria-labelledby="invoice-preview-title"
        aria-modal="true"
        className="max-h-[calc(100vh-2rem)] w-full max-w-[1180px] overflow-y-auto rounded-2xl bg-white shadow-2xl"
        role="dialog"
      >
        <div className="flex items-start justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 id="invoice-preview-title" className="text-base font-semibold text-slate-800">
              开票信息预览
            </h2>
          </div>
          <button
            aria-label="关闭开票信息预览"
            autoFocus
            className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            onClick={onClose}
            type="button"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-x-auto p-4 sm:p-6">
          <InvoiceTicketPreview data={data} />
        </div>
      </section>
    </div>
  );
}
