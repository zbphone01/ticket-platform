import { useId, useState } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../api/router";
import { LIST_PAGE_SIZE } from "../lib/listPagination";
import ListPagination from "./ListPagination";

const REVIEW_PREVIEW_SIZE = 2;

type OrderInvoiceDetail = Extract<inferRouterOutputs<AppRouter>["invoice"]["detail"], { bytedanceSnapshot: string }>;
type OrderCandidate = OrderInvoiceDetail["candidates"][number];
type DetailLine = OrderInvoiceDetail["bytedanceDonations"][number] & {
  match?: OrderCandidate;
  reason?: string | null;
  eligible?: boolean;
};

type Props = {
  invoice: Pick<OrderInvoiceDetail, "title" | "taxNo">;
  lines: DetailLine[];
  page: number;
  identifierLines?: DetailLine[];
  showStatus?: boolean;
  disclosure?: { expanded: boolean; onToggle: () => void };
};

function orderIdentifier(match?: OrderCandidate) {
  return match?.identifiers.find(field => field.type === "order_no");
}

export function BytedanceInvoiceDetails({
  invoice, lines, page, identifierLines = lines, showStatus, disclosure,
}: Props) {
  const tableId = useId();
  const fieldNames = new Set(identifierLines.flatMap(line => {
    const identifier = orderIdentifier(line.match);
    return identifier ? [identifier.fieldName] : [];
  }));
  const pageLines = disclosure && !disclosure.expanded
    ? lines.slice(0, REVIEW_PREVIEW_SIZE)
    : lines.slice((page - 1) * LIST_PAGE_SIZE, page * LIST_PAGE_SIZE);

  return (
    <section className="invoice-applicant-information-section">
      <div className="invoice-flow-confirmation-row-flex-flex-wrap">
        <div className="min-w-0 break-words">
          <h2 className="section-title">发票请求明细</h2>
          <p className="invoice-applicant-information-p">
            {invoice.title} / {invoice.taxNo || "-"}
          </p>
        </div>
        {disclosure ? (
          <button
            type="button"
            className="invoice-review-badge-rounded-full cursor-pointer hover:bg-emerald-100"
            aria-expanded={disclosure.expanded}
            aria-controls={tableId}
            onClick={disclosure.onToggle}
          >
            {disclosure.expanded ? "收起" : `展开共${lines.length}条明细`}
          </button>
        ) : (
          <span className="invoice-review-badge-rounded-full">共 {lines.length} 条明细</span>
        )}
      </div>
      <table id={tableId} className="invoice-review-table meituan-confirmation-table">
        <thead className="table-heading">
          <tr>
            <th scope="col" className="table-cell">账单ID</th>
            <th scope="col" className="table-cell">捐赠编号</th>
            <th scope="col" className="table-cell">{fieldNames.size === 1 ? [...fieldNames][0] : "订单号"}</th>
            <th scope="col" className="invoice-review-th">请求开票金额</th>
            <th scope="col" className="invoice-review-th">认账订单金额</th>
            {showStatus && <th scope="col" className="table-cell">状态</th>}
          </tr>
        </thead>
        <tbody>
          {pageLines.map((line, index) => {
            const identifier = orderIdentifier(line.match);
            return (
              <tr key={index}>
                <td className="table-cell-id table-cell">{line.billId}</td>
                <td className="table-cell-id table-cell">{line.donationNo}</td>
                <td className="table-cell-id table-cell">
                  {fieldNames.size > 1 && identifier && `${identifier.fieldName}：`}
                  {identifier?.value || line.match?.billNo || "-"}
                </td>
                <td className="table-value table-cell">￥{line.amount}</td>
                <td className="table-value table-cell">{line.match ? `￥${line.match.orderAmount.toFixed(2)}` : "-"}</td>
                {showStatus && <td className="table-cell">{line.eligible ? "可开票" : line.reason || "不可用"}</td>}
              </tr>
            );
          })}
          {!lines.length && (
            <tr><td colSpan={showStatus ? 6 : 5} className="table-cell text-center">暂无明细</td></tr>
          )}
        </tbody>
      </table>
    </section>
  );
}

export function BytedanceReviewDetails({ invoice }: { invoice: OrderInvoiceDetail }) {
  const [expanded, setExpanded] = useState(false);
  const [page, setPage] = useState(1);
  const submitted = new Map(invoice.candidates.filter(candidate => candidate.isSelected)
    .map(candidate => [candidate.inputOrderNo, candidate] as const));
  const lines = invoice.bytedanceDonations.flatMap(line => {
    const match = submitted.get(line.donationNo);
    return match ? [{ ...line, match }] : [];
  });
  const disclosure = lines.length > REVIEW_PREVIEW_SIZE ? {
    expanded,
    onToggle: () => {
      setExpanded(value => !value);
      setPage(1);
    },
  } : undefined;

  return (
    <>
      <BytedanceInvoiceDetails
        invoice={invoice}
        lines={lines}
        page={page}
        disclosure={disclosure}
      />
      {expanded && <ListPagination page={page} total={lines.length} loading={false} onPageChange={setPage} />}
    </>
  );
}
