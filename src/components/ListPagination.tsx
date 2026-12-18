import { ChevronDown } from "lucide-react";
import { Fragment, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { LIST_PAGE_SIZE } from "../lib/listPagination";

type Props = {
  page: number;
  total: number | undefined;
  onPageChange: (page: number) => void;
  loading: boolean;
  pageSizeControl?: {
    value: number;
    options: readonly number[];
    onChange: (pageSize: number) => void;
  };
};

export default function ListPagination({
  page,
  total,
  onPageChange,
  loading,
  pageSizeControl,
}: Props) {
  const pageSize = pageSizeControl?.value ?? LIST_PAGE_SIZE;
  const last = Math.max(1, Math.ceil((total ?? 0) / pageSize));

  useEffect(() => {
    if (!loading && total !== undefined && page > last) onPageChange(last);
  }, [last, loading, onPageChange, page, total]);

  const threshold = pageSizeControl?.options[0] ?? LIST_PAGE_SIZE;
  if (total === undefined || total <= threshold) return null;

  const pages = [1];
  for (let n = Math.max(2, page - 2); n <= Math.min(last - 1, page + 2); n++) {
    pages.push(n);
  }
  if (last > 1) pages.push(last);

  return (
    <nav
      aria-label="列表分页"
      className="list-pagination-nav"
    >
      <span className="ui-text-sm-text-muted-foreground">
        共 {total.toLocaleString("zh-CN")} 条
      </span>
      <div className="list-pagination-row">
        {pageSizeControl && (
          <div className="ui-relative-w-fit">
            <select
              aria-label="每页条数"
              className="select-field list-pagination-select"
              value={pageSize}
              disabled={loading}
              onChange={(event) => {
                pageSizeControl.onChange(Number(event.target.value));
                onPageChange(1);
              }}
            >
              {pageSizeControl.options.map((size) => (
                <option key={size} value={size}>每页 {size} 条</option>
              ))}
            </select>
            <ChevronDown aria-hidden="true" className="select-field-chevron" />
          </div>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading || page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          上一页
        </Button>
        {pages.map((n, i) => (
          <Fragment key={n}>
            {i > 0 && n - pages[i - 1] > 1 && <span aria-hidden="true">…</span>}
            <Button
              type="button"
              size="sm"
              variant={page === n ? "default" : "ghost"}
              aria-current={page === n ? "page" : undefined}
              aria-label={`第 ${n} 页`}
              disabled={loading}
              onClick={() => onPageChange(n)}
            >
              {n}
            </Button>
          </Fragment>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading || page >= last}
          onClick={() => onPageChange(page + 1)}
        >
          下一页
        </Button>
      </div>
    </nav>
  );
}
