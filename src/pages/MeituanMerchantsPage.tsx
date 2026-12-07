import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { DashboardYearSelect, getDashboardYear } from "../components/DashboardYearSelect";
import ListPagination from "../components/ListPagination";
import { trpc } from "../providers/trpc";

const amountColumns = { income: "收入金额", invoicedAmount: "已开票金额" } as const;
type AmountSort = { field: keyof typeof amountColumns; direction: "asc" | "desc" };

export default function MeituanMerchantsPage() {
  const [params, setParams] = useSearchParams();
  const year = getDashboardYear(params);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<AmountSort>();
  const merchants = trpc.dashboard.meituanMerchantSummary.useQuery({
    year,
    page,
    search: search.trim(),
    sort,
  });
  let status = search.trim() ? "未找到匹配的门店" : "暂无门店数据";
  if (merchants.isLoading) status = "正在加载商户数据…";
  if (merchants.isError) status = "商户数据加载失败";

  return (
    <section aria-labelledby="meituan-merchants-title" className="ui-space-y-4">
      <header className="meituan-merchants-header">
        <div className="page-heading">
          <Link to={`/dashboard?year=${year}`} aria-label="返回数据面板" className="page-back-button">
            <ArrowLeft className="icon-small" aria-hidden="true" />
          </Link>
          <h1 id="meituan-merchants-title" className="page-title">
            美团公益
          </h1>
        </div>
        <div className="ui-ml-auto">
          <DashboardYearSelect
            selectedYear={year}
            onYearChange={(year) => {
              setPage(1);
              setParams({ year }, { replace: true });
            }}
          />
        </div>
      </header>
      <input
        type="search"
        aria-label="搜索门店ID或捐款人/单位"
        placeholder="搜索门店ID或捐款人/单位"
        maxLength={255}
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
          setPage(1);
        }}
        className="meituan-merchants-input"
      />
      <div className="meituan-merchant-detail-table-frame">
        <table aria-label="美团公益商户列表" className="meituan-merchants-table">
          <thead className="table-heading ui-border-b-border-slate-100">
            <tr>
              <th scope="col" className="list-cell">
                门店ID
              </th>
              <th scope="col" className="list-cell">
                捐款人/单位
              </th>
              {(["income", "invoicedAmount"] as const).map((field) => {
                const direction = sort?.field === field ? sort.direction : undefined;
                return (
                  <th
                    key={field}
                    scope="col"
                    className="invoice-records-th"
                    aria-sort={direction && (direction === "asc" ? "ascending" : "descending")}
                  >
                    <button
                      type="button"
                      className="meituan-merchants-button"
                      onClick={() => {
                        setSort({ field, direction: direction === "desc" ? "asc" : "desc" });
                        setPage(1);
                      }}
                    >
                      {amountColumns[field]}{" "}
                      <span aria-hidden="true">
                        {direction === "desc" ? "↓" : direction === "asc" ? "↑" : "↕"}
                      </span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {merchants.isSuccess && merchants.data.items.length > 0 ? (
              merchants.data.items.map((merchant) => (
                <tr key={merchant.merchantId} className="meituan-merchants-tr">
                  <td className="table-cell-id meituan-merchant-detail-td">
                    <Link
                      to={`/dashboard/meituan/detail?${new URLSearchParams({ year: String(year), merchantId: merchant.merchantId })}`}
                      aria-label={`查看门店 ${merchant.merchantId} 的认账明细`}
                      className="meituan-merchants-link-text-sky-700"
                    >
                      {merchant.merchantId}
                    </Link>
                  </td>
                  <td className="meituan-merchants-td">{merchant.merchantName?.trim() || "—"}</td>
                  <td className="table-value list-cell">
                    {merchant.income.replace(/\B(?=(\d{3})+\.)/g, ",")}
                  </td>
                  <td className="table-value list-cell">
                    {merchant.invoicedAmount.replace(/\B(?=(\d{3})+\.)/g, ",")}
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
        total={merchants.data?.total}
        loading={merchants.isLoading}
        onPageChange={setPage}
      />
    </section>
  );
}
