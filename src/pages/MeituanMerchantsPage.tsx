import { Link, useSearchParams } from "react-router";
import { Button } from "../components/ui/button";
import { getDashboardYear } from "./DashboardPage";

export default function MeituanMerchantsPage() {
  const [params] = useSearchParams();
  const year = getDashboardYear(params);

  return (
    <section aria-labelledby="meituan-merchants-title" className="space-y-4">
      <header className="flex flex-wrap items-center gap-3">
        <h1 id="meituan-merchants-title" className="text-2xl font-semibold tracking-tight text-slate-900">美团公益</h1>
        <span className="text-sm text-slate-500">{year} 年度</span>
        <Button asChild variant="outline" className="ml-auto">
          <Link to={`/dashboard?year=${year}`}>返回数据面板</Link>
        </Button>
      </header>
      <div className="overflow-x-auto rounded-2xl border border-sky-100 bg-white shadow-sm">
        <table aria-label="美团公益商户列表" className="w-full min-w-[560px] border-collapse text-left text-sm">
          <thead className="border-b border-slate-100 bg-slate-50 text-slate-600">
            <tr>
              <th scope="col" className="px-5 py-4 font-medium">商户ID</th>
              <th scope="col" className="px-5 py-4 font-medium">商户名称</th>
              <th scope="col" className="px-5 py-4 text-right font-medium">收入金额</th>
              <th scope="col" className="px-5 py-4 text-right font-medium">已开票金额</th>
            </tr>
          </thead>
          <tbody>
            <tr><td colSpan={4} className="px-5 py-8 text-center text-slate-500">暂无商户数据</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
