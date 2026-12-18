import { ArrowLeft } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { trpc } from "../providers/trpc";
import { DashboardYearSelect, getDashboardYear } from "../components/DashboardYearSelect";

export default function GongyiBaobeiSellersPage() {
  const [params, setParams] = useSearchParams();
  const year = getDashboardYear(params);
  const sellers = trpc.invoice.listGongyiBaobeiSellers.useQuery({ year });

  return (
    <section aria-labelledby="gongyi-baobei-sellers-title" className="ui-space-y-4">
      <header className="meituan-merchants-header">
        <div className="page-heading">
          <Link to={`/dashboard?year=${year}`} aria-label="返回数据面板" className="page-back-button">
            <ArrowLeft className="icon-small" aria-hidden="true" />
          </Link>
          <h1 id="gongyi-baobei-sellers-title" className="page-title">公益宝贝</h1>
        </div>
        <div className="ui-ml-auto">
          <DashboardYearSelect
            selectedYear={year}
            onYearChange={(year) => setParams({ year }, { replace: true })}
          />
        </div>
      </header>
      <div className="meituan-merchant-detail-table-frame">
        <table aria-label="公益宝贝店铺列表" className="meituan-merchants-table">
          <thead className="table-heading ui-border-b-border-slate-100">
            <tr>
              <th scope="col" className="list-cell">卖家ID</th>
              <th scope="col" className="list-cell">店铺名称</th>
              <th scope="col" className="invoice-records-th">开票请求金额</th>
              <th scope="col" className="invoice-records-th">已开票金额</th>
            </tr>
          </thead>
          <tbody>
            {sellers.data?.map(seller => (
              <tr key={seller.sellerId} className="ui-border-t-border-sky-100">
                <td className="list-cell">{seller.sellerId}</td>
                <td className="list-cell break-all">{seller.names.map(name => <div key={name}>{name}</div>)}</td>
                <td className="table-cell text-right">¥{seller.amount}</td>
                <td />
              </tr>
            ))}
            {!sellers.data?.length && (
              <tr><td colSpan={4} className="meituan-merchant-detail-td-px-5">
                {sellers.isError ? "店铺数据加载失败" : sellers.isPending ? "正在加载…" : "暂无店铺数据"}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
