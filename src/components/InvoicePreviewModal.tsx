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
  "ticket-preview-columns";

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
    <div className="invoice-preview-modal-container">
      <div className="invoice-preview-modal-grid">
        <dl>
          <div className="ui-flex-gap-1">
            <dt className="ui-text--a75f3b">票据代码：</dt>
            <dd className="ui-tabular-nums">{data.ticketCode}</dd>
          </div>
          <div className="ui-flex-gap-1">
            <dt className="ui-text--a75f3b">交款人统一社会信用代码：</dt>
            <dd>{data.payerCreditCode}</dd>
          </div>
          <div className="ui-flex-gap-1">
            <dt className="ui-text--a75f3b">交款人：</dt>
            <dd>{data.payerName}</dd>
          </div>
        </dl>
        <dl className="ui-min-w--280px--justify-self-end">
          <div className="ui-flex-gap-1">
            <dt className="ui-text--a75f3b">票据号码：</dt>
            <dd className="ui-tabular-nums">{displayIdentifier(data.ticketNo)}</dd>
          </div>
          <div className="ui-flex-gap-1">
            <dt className="ui-text--a75f3b">校验码：</dt>
            <dd>{displayIdentifier(data.verificationCode)}</dd>
          </div>
          <div className="ui-flex-gap-1">
            <dt className="ui-text--a75f3b">开票日期：</dt>
            <dd className="ui-tabular-nums">{displayIdentifier(data.invoiceDate)}</dd>
          </div>
        </dl>
      </div>

      <div className="invoice-preview-modal-container-overflow-hidden">
        <div className={`ui-grid ${columnGridClass} invoice-preview-modal-container-bg--fffaf4`}>
          {detailColumns.map((column, index) => (
            <div
              className={`invoice-preview-modal-container-border-b ${
                index < detailColumns.length - 1 ? "ui-border-r" : ""
              }`}
              key={column.key}
            >
              {column.label}
            </div>
          ))}
        </div>

        <div className={`ui-grid-min-h--190px ${columnGridClass}`}>
          {detailColumns.map((column, index) => (
            <div
              className={index < detailColumns.length - 1 ? "ui-border-r-border--c98c68" : ""}
              key={column.key}
            >
              {data.items.map((item, rowIndex) => (
                <div
                  className={`ui-px-2-py-2 ${
                    column.align === "center" ? "ui-text-center" : ""
                  } ${column.align === "right" ? "ui-text-right-tabular-nums" : ""} ${
                    column.key === "remarks" ? "invoice-preview-modal-container-break-all" : ""
                  }`}
                  key={`${rowIndex}-${column.key}`}
                >
                  {item[column.key]}
                </div>
              ))}
            </div>
          ))}
        </div>

        <div className="invoice-preview-modal-grid-grid">
          <div className="invoice-preview-modal-row">
            <span className="ui-shrink-0-text--a75f3b">金额合计（大写）</span>
            <span className="ui-text-base">{data.amountUppercase}</span>
          </div>
          <div className="invoice-preview-modal-row-flex">
            <span className="ui-text--a75f3b">（小写）</span>
            <span className="ui-text-base-tabular-nums">{data.amountLowercase}</span>
          </div>
        </div>

        <div className="invoice-preview-modal-grid-grid-min-h--150px">
          <div className="invoice-preview-modal-row-flex-flex-col">
            {"其他信息".split("").map((character) => (
              <span key={character}>{character}</span>
            ))}
          </div>
          <div className="invoice-preview-modal-container-whitespace-pre-line">{data.otherInfo}</div>
        </div>
      </div>

      <div className="invoice-preview-modal-grid-grid-grid-cols--1-5fr-0-8fr-0-6fr">
        <div>
          <span className="ui-text--a75f3b">收款单位（章）：</span>
          {data.receivingUnit}
        </div>
        <div>
          <span className="ui-text--a75f3b">复核人：</span>
          {data.reviewer}
        </div>
        <div>
          <span className="ui-text--a75f3b">收款人：</span>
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
      className="invoice-preview-modal-row-fixed"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <section
        aria-labelledby="invoice-preview-title"
        aria-modal="true"
        className="invoice-preview-modal-section"
        role="dialog"
      >
        <div className="invoice-preview-modal-row-flex-items-start">
          <div>
            <h2 id="invoice-preview-title" className="invoice-preview-modal-h2">
              开票信息预览
            </h2>
          </div>
          <button
            aria-label="关闭开票信息预览"
            autoFocus
            className="invoice-preview-modal-button"
            onClick={onClose}
            type="button"
          >
            <X className="icon-medium" aria-hidden="true" />
          </button>
        </div>

        <div className="invoice-preview-modal-table-frame">
          <InvoiceTicketPreview data={data} />
        </div>
      </section>
    </div>
  );
}
