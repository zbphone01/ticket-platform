import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { getDashboardYear } from "../components/DashboardYearSelect";
import ListPagination from "../components/ListPagination";
import { trpc } from "../providers/trpc";

export default function MeituanMerchantDetailPage() {
  const [params] = useSearchParams();
  const year = getDashboardYear(params);
  const merchantId = params.get("merchantId") ?? "";
  const [page, setPage] = useState(1);
  const changes = trpc.dashboard.meituanMerchantChanges.useQuery(
    { year, merchantId, page },
    { enabled: !!merchantId },
  );
  let status = "该年度暂无认账明细";
  if (!merchantId) status = "缺少门店ID";
  else if (changes.isLoading) status = "正在加载认账明细…";
  else if (changes.isError) status = "认账明细加载失败";

  return (
    <section className="ui-space-y-4" aria-labelledby="merchant-detail-title">
      <header className="page-heading">
        <Link
          to={`/dashboard/meituan?year=${year}`}
          aria-label="返回美团公益门店列表"
          className="page-back-button"
        >
          <ArrowLeft className="icon-small" aria-hidden="true" />
        </Link>
        <h1 id="merchant-detail-title" className="page-title">
          门店认账明细
        </h1>
      </header>
      <div className="meituan-merchant-detail-table-frame">
        <table className="meituan-merchant-detail-table" aria-label="门店认账明细">
          <thead>
            <tr>
              <td colSpan={4} className="merchant-detail-summary">
                门店ID：{merchantId}（{year}年度）
              </td>
            </tr>
            <tr className="table-heading">
              <th scope="col" className="list-cell">
                银行到账日期
              </th>
              <th scope="col" className="list-cell">
                订单明细ID
              </th>
              <th scope="col" className="list-cell">
                NC项目名称
              </th>
              <th scope="col" className="invoice-records-th">
                认账金额
              </th>
            </tr>
          </thead>
          <tbody>
            {changes.data?.items.length ? (
              changes.data.items.map((row) => (
                <tr key={row.id} className="ui-border-t-border-slate-100">
                  <td className="summary-number-cell">{row.bankArrivalDate ?? "—"}</td>
                  <td className="meituan-merchant-detail-td">{row.detailId}</td>
                  <td className="meituan-merchant-detail-td">{row.ncProjectName ?? "—"}</td>
                  <td className="table-value summary-number-cell">
                    {row.kind === "reverse" && <span className="meituan-merchant-detail-label">撤销</span>}
                    {row.amount.replace(/\B(?=(\d{3})+\.)/g, ",")}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={4} className="meituan-merchant-detail-td-px-5">
                  {status}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <ListPagination
        page={page}
        total={changes.data?.total}
        loading={changes.isLoading}
        onPageChange={setPage}
      />
    </section>
  );
}
