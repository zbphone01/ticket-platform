import ListPagination from "../components/ListPagination";
import { AlertCircle, CircleSlash2, Clock3, Plus, RotateCcw, ShieldCheck, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "../components/ui/button";
import { trpc } from "../providers/trpc";

type RefundStatus = "queued" | "pending_review" | "no_refund_needed" | "completed" | "match_failed";

const statusStyles: Record<RefundStatus, { label: string; icon: typeof Clock3; className: string }> = {
  queued: { label: "排队中", icon: Clock3, className: "invoice-records-class-name" },
  pending_review: { label: "待审核", icon: ShieldCheck, className: "status-pending-review" },
  no_refund_needed: { label: "无需红冲", icon: CircleSlash2, className: "invoice-records-class-name" },
  completed: { label: "已完成", icon: RotateCcw, className: "invoice-flow-confirmation-label-bg-rose-50" },
  match_failed: { label: "匹配失败", icon: AlertCircle, className: "dashboard-icon-bg-rose-100" },
};

function StatusBadge({ status }: { status: RefundStatus }) {
  const config = statusStyles[status];
  const Icon = config.icon;
  return <span className={`invoice-review-badge ${config.className}`}><Icon className="ui-size-3-5" aria-hidden="true" />{config.label}</span>;
}

function formatAmount(value: number) {
  return `¥${value.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function RefundRecordsPage() {
  const [visibleOrderTask, setVisibleOrderTask] = useState<{ id: number; orderNos: string[] } | null>(null);
  const [page, setPage] = useState(1);
  const listQuery = trpc.refund.list.useQuery({ page }, {
    refetchInterval: (query) => query.state.data?.items.some((record) => record.status === "queued") ? 3_000 : false,
  });

  return (
    <section aria-label="退款红冲记录">
      <div className="meituan-invoice-uploads-row">
        <Button asChild className="refund-records-button">
          <Link to="/refunds/new"><Plus className="icon-small" aria-hidden="true" />批量退款</Link>
        </Button>
      </div>

      {listQuery.error ? <div className="invoice-records-container">退款红冲记录加载失败：{listQuery.error.message}</div> : null}

      <div className="new-refund-request-form">
        <div className="table-scroll">
          <table className="refund-records-table">
            <thead><tr className="table-heading ui-border-b-border-rose-100">
              <th className="list-cell">任务ID</th><th className="list-cell">提交时间</th><th className="list-cell">订单号</th>
              <th className="list-cell">票据结果</th><th className="list-cell">最后操作</th><th className="list-cell">任务状态</th>
            </tr></thead>
            <tbody className="ui-divide-y-divide-rose-50">
              {(listQuery.data?.items ?? []).map((task) => (
                <tr key={task.id} className="refund-records-tr">
                  <td className="table-cell-id summary-number-cell">{task.id}</td>
                  <td className="table-date record-time-cell">{task.submittedAt}</td>
                  <td className="refund-records-td">
                    <p>{task.inputCount} 个订单号{task.status === "pending_review" ? `（其中${task.matchedInputCount}个已开票）` : ""}</p>
                    <div className="refund-records-container">
                      {task.orderNos.slice(0, 3).map((orderNo) => <p key={orderNo} className="ui-break-all">{orderNo}</p>)}
                      {task.orderNos.length > 3 ? (
                        <button type="button" className="refund-records-button-block" onClick={() => setVisibleOrderTask({ id: task.id, orderNos: task.orderNos })} aria-label={`查看任务 ${task.id} 的全部订单号`}>…</button>
                      ) : null}
                    </div>
                  </td>
                  <td className="refund-records-td-px-5">
                    {task.results.map((result) => {
                      const resultStatus = result.status === "red_flushed" ? "已红冲" : result.status === "rejected" ? "已驳回" : "待审核";
                      const resultClassName = result.status === "red_flushed" ? "ui-text-rose-600" : result.status === "rejected" ? "ui-text-slate-500" : "ui-text-amber-600";
                      return (
                        <p key={result.id}>
                          <Link to={`/refunds/results/${result.id}/review`} className="refund-records-link">{result.invoiceNo}</Link>
                          <span className="ui-ml-2-text-slate-400">退款 {result.refundedOrderCount} 单 / {formatAmount(result.refundedAmount)}</span>
                          <span className={`ui-ml-2 ${resultClassName}`}>{resultStatus}</span>
                        </p>
                      );
                    })}
                    {task.results.length === 0 ? "-" : null}
                  </td>
                  <td className="refund-records-td-px-5-py-4"><p>{task.lastOperatorAccount}</p><p className="ui-tabular-nums-text-slate-400">{task.lastOperatedAt}</p></td>
                  <td className="list-cell"><StatusBadge status={task.status} /></td>
                </tr>
              ))}
              {!listQuery.isLoading && (listQuery.data?.items.length ?? 0) === 0 ? <tr><td colSpan={6} className="invoice-records-td-px-5-py-14">暂无退款红冲任务</td></tr> : null}
              {listQuery.isLoading ? <tr><td colSpan={6} className="invoice-records-td-px-5-py-14">正在加载退款红冲记录...</td></tr> : null}
            </tbody>
          </table>
        </div>
      </div>
      <ListPagination page={page} total={listQuery.data?.total} loading={listQuery.isLoading} onPageChange={setPage} />

      {visibleOrderTask ? (
        <div className="new-refund-request-row-fixed" role="dialog" aria-modal="true" aria-labelledby="refund-order-list-title" onMouseDown={(event) => event.target === event.currentTarget && setVisibleOrderTask(null)}>
          <div className="refund-records-row">
            <div className="refund-records-row-flex">
              <div><h2 id="refund-order-list-title" className="section-title">全部提交订单号</h2><p className="help-text ui-mt-1">任务 {visibleOrderTask.id} · 共 {visibleOrderTask.orderNos.length} 个</p></div>
              <Button type="button" variant="ghost" size="icon" onClick={() => setVisibleOrderTask(null)} aria-label="关闭订单号弹窗"><X className="icon-small" /></Button>
            </div>
            <div className="refund-records-container-min-h-0">
              <ol className="ui-space-y-2">{visibleOrderTask.orderNos.map((orderNo, index) => <li key={`${orderNo}-${index}`} className="refund-records-li"><span className="refund-records-label">{index + 1}.</span><span className="refund-records-label-min-w-0">{orderNo}</span></li>)}</ol>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
