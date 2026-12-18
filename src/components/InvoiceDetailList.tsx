import { useId, useState, type ReactNode } from "react";
import { INVOICE_DETAIL_PAGE_SIZES } from "../lib/listPagination";
import ListPagination from "./ListPagination";

const PREVIEW_SIZE = 2;

type Props<T> = {
  lines: readonly T[];
  category?: string;
  review?: boolean;
  description: ReactNode;
  autoColumns?: boolean;
  children: (rows: T[], preview: boolean) => ReactNode;
};

export function InvoiceDetailList<T>(props: Props<T>) {
  const [pageSize, setPageSize] = useState<number>(INVOICE_DETAIL_PAGE_SIZES[0]);
  // 分类切换时重置页码，保留用户选择的每页条数。
  return <DetailPage key={props.category} {...props} pageSize={pageSize} setPageSize={setPageSize} />;
}

function DetailPage<T>({
  lines, review, description, autoColumns = true, children, pageSize, setPageSize,
}: Props<T> & { pageSize: number; setPageSize: (size: number) => void }) {
  const tableId = useId();
  const [expanded, setExpanded] = useState(false);
  const [page, setPage] = useState(1);
  const canToggle = review && lines.length > PREVIEW_SIZE;
  const preview = Boolean(review && !expanded);
  const rows = preview
    ? lines.slice(0, PREVIEW_SIZE)
    : lines.slice((page - 1) * pageSize, page * pageSize);

  function toggleDetails() {
    setExpanded(value => !value);
    setPage(1);
  }

  return (
    <>
      <section className={autoColumns
        ? "invoice-applicant-information-section meituan-invoice-results-frame"
        : "invoice-applicant-information-section"}>
        <div className="invoice-flow-confirmation-row-flex-flex-wrap">
          <div className="min-w-0 break-words">
            <h2 className="section-title">发票请求明细</h2>
            <p className="invoice-applicant-information-p">{description}</p>
          </div>
          {canToggle ? (
            <button
              type="button"
              className="invoice-review-badge-rounded-full cursor-pointer hover:bg-emerald-100"
              aria-expanded={expanded}
              aria-controls={tableId}
              onClick={toggleDetails}
            >
              {expanded ? "收起" : `展开共${lines.length}条明细`}
            </button>
          ) : (
            <span className="invoice-review-badge-rounded-full">共 {lines.length} 条明细</span>
          )}
        </div>
        <div id={tableId}>{children(rows, preview)}</div>
        {canToggle && !expanded && (
          <button
            type="button"
            className="mx-auto flex h-8 w-14 cursor-pointer items-center justify-center gap-1 rounded text-slate-400 hover:text-sky-600 focus-visible:text-sky-600"
            aria-label="点击展开全部明细"
            title="点击展开全部明细"
            aria-controls={tableId}
            aria-expanded={false}
            onClick={toggleDetails}
          >
            <span className="size-1 rounded-full bg-current" />
            <span className="size-1 rounded-full bg-current" />
            <span className="size-1 rounded-full bg-current" />
          </button>
        )}
      </section>
      {!preview && (
        <ListPagination
          page={page}
          total={lines.length}
          loading={false}
          onPageChange={setPage}
          pageSizeControl={{ value: pageSize, options: INVOICE_DETAIL_PAGE_SIZES, onChange: setPageSize }}
        />
      )}
    </>
  );
}
