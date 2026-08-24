import { AlertCircle, CircleSlash2, Clock3, Plus, RotateCcw, ShieldCheck, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "../components/ui/button";
import { trpc } from "../providers/trpc";

type RefundStatus = "queued" | "pending_review" | "no_refund_needed" | "completed" | "match_failed";

const statusStyles: Record<RefundStatus, { label: string; icon: typeof Clock3; className: string }> = {
  queued: { label: "排队中", icon: Clock3, className: "bg-slate-100 text-slate-600 ring-slate-200" },
  pending_review: { label: "待审核", icon: ShieldCheck, className: "bg-amber-50 text-amber-700 ring-amber-200" },
  no_refund_needed: { label: "无需红冲", icon: CircleSlash2, className: "bg-slate-100 text-slate-600 ring-slate-200" },
  completed: { label: "已完成", icon: RotateCcw, className: "bg-rose-50 text-rose-700 ring-rose-200" },
  match_failed: { label: "匹配失败", icon: AlertCircle, className: "bg-rose-100 text-rose-700 ring-rose-200" },
};

function StatusBadge({ status }: { status: RefundStatus }) {
  const config = statusStyles[status];
  const Icon = config.icon;
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${config.className}`}><Icon className="size-3.5" aria-hidden="true" />{config.label}</span>;
}

function formatAmount(value: number) {
  return `¥${value.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function RefundRecordsPage() {
  const [visibleOrderTask, setVisibleOrderTask] = useState<{ id: number; orderNos: string[] } | null>(null);
  const listQuery = trpc.refund.list.useQuery(undefined, {
    refetchInterval: (query) => query.state.data?.some((record) => record.status === "queued") ? 3_000 : false,
  });

  return (
    <section aria-label="退款红冲记录">
      <div className="mb-4 flex justify-end">
        <Button asChild className="h-10 rounded-lg bg-rose-600 px-4 text-white shadow-sm hover:bg-rose-700">
          <Link to="/refunds/new"><Plus className="size-4" aria-hidden="true" />批量退款</Link>
        </Button>
      </div>

      {listQuery.error ? <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">退款红冲记录加载失败：{listQuery.error.message}</div> : null}

      <div className="overflow-hidden rounded-2xl border border-rose-100 bg-white shadow-[0_10px_30px_rgba(190,70,90,0.07)]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1120px] border-collapse text-left">
            <thead><tr className="border-b border-rose-100 bg-rose-50/70 text-xs font-semibold text-slate-500">
              <th className="px-5 py-4">任务ID</th><th className="px-5 py-4">提交时间</th><th className="px-5 py-4">订单号</th>
              <th className="px-5 py-4">票据结果</th><th className="px-5 py-4">最后操作</th><th className="px-5 py-4">任务状态</th>
            </tr></thead>
            <tbody className="divide-y divide-rose-50">
              {(listQuery.data ?? []).map((task) => (
                <tr key={task.id} className="align-top text-sm text-slate-600 transition-colors hover:bg-rose-50/40">
                  <td className="whitespace-nowrap px-5 py-4 font-mono text-xs text-slate-500">{task.id}</td>
                  <td className="whitespace-nowrap px-5 py-4 text-xs tabular-nums text-slate-500">{task.submittedAt}</td>
                  <td className="max-w-80 px-5 py-4 text-xs text-slate-600">
                    <p>{task.inputCount} 个订单号{task.status === "pending_review" ? `（其中${task.matchedInputCount}个已开票）` : ""}</p>
                    <div className="mt-1 space-y-1 font-mono text-slate-400">
                      {task.orderNos.slice(0, 3).map((orderNo) => <p key={orderNo} className="break-all">{orderNo}</p>)}
                      {task.orderNos.length > 3 ? (
                        <button type="button" className="block text-base leading-4 text-sky-700 hover:text-sky-800" onClick={() => setVisibleOrderTask({ id: task.id, orderNos: task.orderNos })} aria-label={`查看任务 ${task.id} 的全部订单号`}>…</button>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-5 py-4 text-xs leading-6">
                    {task.results.map((result) => {
                      const resultStatus = result.status === "red_flushed" ? "已红冲" : result.status === "rejected" ? "已驳回" : "待审核";
                      const resultClassName = result.status === "red_flushed" ? "text-rose-600" : result.status === "rejected" ? "text-slate-500" : "text-amber-600";
                      return (
                        <p key={result.id}>
                          <Link to={`/refunds/results/${result.id}/review`} className="font-mono text-sky-700 hover:underline">{result.invoiceNo}</Link>
                          <span className="ml-2 text-slate-400">退款 {result.refundedOrderCount} 单 / {formatAmount(result.refundedAmount)}</span>
                          <span className={`ml-2 ${resultClassName}`}>{resultStatus}</span>
                        </p>
                      );
                    })}
                    {task.results.length === 0 ? "-" : null}
                  </td>
                  <td className="px-5 py-4 text-xs leading-5 text-slate-500"><p>{task.lastOperatorAccount}</p><p className="tabular-nums text-slate-400">{task.lastOperatedAt}</p></td>
                  <td className="px-5 py-4"><StatusBadge status={task.status} /></td>
                </tr>
              ))}
              {!listQuery.isLoading && (listQuery.data?.length ?? 0) === 0 ? <tr><td colSpan={6} className="px-5 py-14 text-center text-sm text-slate-400">暂无退款红冲任务</td></tr> : null}
              {listQuery.isLoading && (listQuery.data ?? []).length === 0 ? <tr><td colSpan={6} className="px-5 py-14 text-center text-sm text-slate-400">正在加载退款红冲记录...</td></tr> : null}
            </tbody>
          </table>
        </div>
      </div>

      {visibleOrderTask ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 px-4" role="dialog" aria-modal="true" aria-labelledby="refund-order-list-title" onMouseDown={(event) => event.target === event.currentTarget && setVisibleOrderTask(null)}>
          <div className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-rose-100 bg-white shadow-2xl">
            <div className="flex items-center justify-between gap-4 border-b border-rose-100 px-5 py-4">
              <div><h2 id="refund-order-list-title" className="text-base font-semibold text-slate-900">全部提交订单号</h2><p className="mt-1 text-xs text-slate-400">任务 {visibleOrderTask.id} · 共 {visibleOrderTask.orderNos.length} 个</p></div>
              <Button type="button" variant="ghost" size="icon" onClick={() => setVisibleOrderTask(null)} aria-label="关闭订单号弹窗"><X className="size-4" /></Button>
            </div>
            <div className="min-h-0 overflow-y-auto p-5">
              <ol className="space-y-2">{visibleOrderTask.orderNos.map((orderNo, index) => <li key={`${orderNo}-${index}`} className="flex gap-3 rounded-lg bg-slate-50 px-3 py-2 text-xs"><span className="w-7 shrink-0 text-right tabular-nums text-slate-400">{index + 1}.</span><span className="min-w-0 break-all font-mono text-slate-700">{orderNo}</span></li>)}</ol>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
