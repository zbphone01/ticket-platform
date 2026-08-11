import { AlertCircle, Clock3, Plus, RotateCcw, ShieldCheck } from "lucide-react";
import { Link } from "react-router";
import { Button } from "../components/ui/button";
import { trpc } from "../providers/trpc";

type RefundStatus = "queued" | "pending_review" | "match_failed" | "red_flushed";

const statusStyles: Record<RefundStatus, {
  label: string;
  icon: typeof Clock3;
  className: string;
}> = {
  queued: {
    label: "排队中",
    icon: Clock3,
    className: "bg-slate-100 text-slate-600 ring-slate-200",
  },
  pending_review: {
    label: "待审核",
    icon: ShieldCheck,
    className: "bg-amber-50 text-amber-700 ring-amber-200",
  },
  match_failed: {
    label: "匹配失败",
    icon: AlertCircle,
    className: "bg-rose-100 text-rose-700 ring-rose-200",
  },
  red_flushed: {
    label: "已红冲",
    icon: RotateCcw,
    className: "bg-rose-50 text-rose-700 ring-rose-200",
  },
};

function StatusBadge({ id, status }: { id: number; status: RefundStatus }) {
  const config = statusStyles[status];
  const Icon = config.icon;
  const content = (
    <>
      <Icon className="size-3.5" aria-hidden="true" />
      {config.label}
    </>
  );
  if (status === "pending_review" || status === "red_flushed") {
    return (
      <Link
        to={`/refunds/${id}/review`}
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition hover:brightness-95 ${config.className}`}
      >
        {content}
      </Link>
    );
  }
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${config.className}`}>
      {content}
    </span>
  );
}

export default function RefundRecordsPage() {
  const listQuery = trpc.refund.list.useQuery(undefined, {
    refetchInterval: (query) => query.state.data?.some((record) => record.status === "queued")
      ? 3_000
      : false,
  });

  return (
    <section aria-label="退款红冲记录">
      <div className="mb-4 flex justify-end">
        <Button asChild className="h-10 rounded-lg bg-rose-600 px-4 text-white shadow-sm hover:bg-rose-700">
          <Link to="/refunds/new">
            <Plus className="size-4" aria-hidden="true" />
            退款
          </Link>
        </Button>
      </div>

      {listQuery.error ? (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          退款红冲记录加载失败：{listQuery.error.message}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-2xl border border-rose-100 bg-white shadow-[0_10px_30px_rgba(190,70,90,0.07)]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-left">
            <thead>
              <tr className="border-b border-rose-100 bg-rose-50/70 text-xs font-semibold text-slate-500">
                <th className="px-5 py-4">ID</th>
                <th className="px-5 py-4">请求时间</th>
                <th className="px-5 py-4">退款方式</th>
                <th className="px-5 py-4">票据号码</th>
                <th className="px-5 py-4">操作记录</th>
                <th className="px-5 py-4">状态</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rose-50">
              {(listQuery.data ?? []).map((record) => (
                <tr key={record.id} className="text-sm text-slate-600 transition-colors hover:bg-rose-50/40">
                  <td className="whitespace-nowrap px-5 py-4 font-mono text-xs text-slate-500">{record.id}</td>
                  <td className="whitespace-nowrap px-5 py-4 text-xs tabular-nums text-slate-500">{record.submittedAt}</td>
                  <td className="whitespace-nowrap px-5 py-4">
                    {record.lookupMethod === "invoice_no" ? "票据号码" : "订单号"}
                  </td>
                  <td className="px-5 py-4 font-mono text-xs text-slate-600">
                    {record.invoiceNo || (record.lookupMethod === "invoice_no" ? record.lookupValue : "-")}
                  </td>
                  <td className="px-5 py-4 text-xs leading-5 text-slate-500">
                    <p>{record.lastOperatorAccount}</p>
                    <p className="tabular-nums text-slate-400">{record.lastOperatedAt}</p>
                  </td>
                  <td className="px-5 py-4">
                    <StatusBadge id={record.id} status={record.status} />
                  </td>
                </tr>
              ))}
              {!listQuery.isLoading && (listQuery.data?.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-14 text-center text-sm text-slate-400">暂无退款红冲申请</td>
                </tr>
              ) : null}
              {listQuery.isLoading && (listQuery.data ?? []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-14 text-center text-sm text-slate-400">正在加载退款红冲记录...</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
