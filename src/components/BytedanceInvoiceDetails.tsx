import { InvoiceDetailList } from "./InvoiceDetailList";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../api/router";

type OrderInvoiceDetail = Extract<inferRouterOutputs<AppRouter>["invoice"]["detail"], { bytedanceSnapshot: string }>;
type OrderCandidate = OrderInvoiceDetail["candidates"][number];
type DetailLine = OrderInvoiceDetail["bytedanceDonations"][number] & {
  match?: OrderCandidate;
  reason?: string | null;
  eligible?: boolean;
};

type Props = {
  gongyi?: boolean;
  invoice: Pick<OrderInvoiceDetail, "title" | "taxNo">;
  lines: DetailLine[];
  category?: string;
  review?: boolean;
  identifierLines?: DetailLine[];
};

function orderIdentifier(match?: OrderCandidate) {
  return match?.identifiers.find(field => field.type === "order_no");
}

export function BytedanceInvoiceDetails({
  gongyi, invoice, lines, category, identifierLines = lines, review = false,
}: Props) {
  const showStatus = !review;
  const fieldNames = new Set(identifierLines.flatMap(line => {
    const identifier = orderIdentifier(line.match);
    return identifier ? [identifier.fieldName] : [];
  }));

  return (
    <InvoiceDetailList
      lines={lines}
      category={category}
      review={review}
      description={<>{invoice.title} / {invoice.taxNo || "-"}</>}
    >
      {pageLines => (
        <table className="invoice-review-table table-auto [overflow-wrap:anywhere]">
          <thead className="table-heading">
            <tr>
              <th scope="col" className="table-cell">{gongyi ? "主订单号" : "账单ID"}</th>
              <th scope="col" className="table-cell">{gongyi ? "子订单号" : "捐赠编号"}</th>
              {!gongyi && <th scope="col" className="table-cell">{fieldNames.size === 1 ? [...fieldNames][0] : "订单号"}</th>}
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
                  {!gongyi && <td className="table-cell-id table-cell">
                    {fieldNames.size > 1 && identifier && `${identifier.fieldName}：`}
                    {identifier?.value || line.match?.billNo || "-"}
                  </td>}
                  <td className="table-value table-cell">￥{line.amount}</td>
                  <td className="table-value table-cell">{line.match ? `￥${line.match.orderAmount.toFixed(2)}` : "-"}</td>
                  {showStatus && <td className="table-cell">{line.eligible ? "可开票" : line.reason || "不可用"}</td>}
                </tr>
              );
            })}
            {!lines.length && (
              <tr><td colSpan={(showStatus ? 6 : 5) - (gongyi ? 1 : 0)} className="table-cell text-center">暂无明细</td></tr>
            )}
          </tbody>
        </table>
      )}
    </InvoiceDetailList>
  );
}

export function BytedanceReviewDetails({ invoice }: { invoice: OrderInvoiceDetail }) {
  const submitted = new Map(invoice.candidates.filter(candidate => candidate.isSelected)
    .map(candidate => [candidate.inputOrderNo, candidate] as const));
  const gongyi = invoice.invoiceMethod === "gongyi_baobei";
  const lines = (gongyi ? invoice.gongyiLines : invoice.bytedanceDonations).flatMap(line => {
    const match = submitted.get(line.donationNo);
    return match ? [{ ...line, match }] : [];
  });
  return <BytedanceInvoiceDetails gongyi={gongyi} invoice={invoice} lines={lines} review />;
}
