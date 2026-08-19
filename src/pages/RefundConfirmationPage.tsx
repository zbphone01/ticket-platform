import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { Button } from "../components/ui/button";
import { trpc } from "../providers/trpc";

function formatAmount(value: number) {
  return `¥${value.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function candidateKey(sourceType: string, billDetailId: number) {
  return `${sourceType}:${billDetailId}`;
}

export default function RefundConfirmationPage() {
  const navigate = useNavigate();
  const { taskId: taskIdParam } = useParams();
  const taskId = Number(taskIdParam);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const detailQuery = trpc.refund.taskDetail.useQuery(
    { id: taskId },
    { enabled: Number.isInteger(taskId) && taskId > 0 },
  );
  const confirmMutation = trpc.refund.confirm.useMutation({
    onSuccess: () => navigate("/refunds", { replace: true }),
  });

  useEffect(() => {
    if (!detailQuery.data) return;
    setSelected((current) => {
      if (Object.keys(current).length > 0) return current;
      return Object.fromEntries(detailQuery.data.lookupResults.flatMap((outcome) => {
        const available = outcome.candidates.filter((candidate) => !candidate.existingRefundResultId);
        return available.length === 1
          ? [[outcome.inputOrderNo, candidateKey(available[0].sourceType, available[0].billDetailId)]]
          : [];
      }));
    });
  }, [detailQuery.data]);

  const selections = useMemo(() => (detailQuery.data?.lookupResults.flatMap((outcome) => {
    const key = selected[outcome.inputOrderNo];
    const candidate = outcome.candidates.find((item) => candidateKey(item.sourceType, item.billDetailId) === key && !item.existingRefundResultId);
    return candidate ? [{ inputOrderNo: outcome.inputOrderNo, sourceType: candidate.sourceType, billDetailId: candidate.billDetailId }] : [];
  }) ?? []), [detailQuery.data, selected]);

  if (!Number.isInteger(taskId) || taskId <= 0) return <Navigate to="/refunds" replace />;
  if (detailQuery.isLoading) return <div className="py-16 text-center text-sm text-slate-500">正在加载退款订单匹配结果...</div>;
  const task = detailQuery.data;
  if (detailQuery.error || !task) {
    return <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700">退款任务加载失败：{detailQuery.error?.message || "任务不存在"}</div>;
  }
  if (task.status !== "pending_confirmation") return <Navigate to="/refunds" replace />;

  return (
    <section className="mx-auto max-w-6xl" aria-labelledby="refund-confirm-title">
      <div className="mb-5 flex items-center gap-3">
        <Button type="button" variant="ghost" size="icon" className="rounded-lg text-slate-500 hover:bg-white hover:text-rose-700" onClick={() => navigate("/refunds")} aria-label="返回退款红冲列表"><ArrowLeft className="size-4" /></Button>
        <div>
          <h1 id="refund-confirm-title" className="text-xl font-semibold tracking-tight text-slate-900">确认实际退款订单</h1>
          <p className="mt-1 text-sm text-slate-500">确认后按原票据生成待审结果；同一票据中的未退款订单仅在红冲审核通过时释放开票占用。</p>
        </div>
      </div>

      <div className="space-y-4">
        {task.lookupResults.map((outcome) => {
          const available = outcome.candidates.filter((candidate) => !candidate.existingRefundResultId);
          return (
            <section key={outcome.inputOrderNo} className="overflow-hidden rounded-2xl border border-rose-100 bg-white shadow-[0_8px_24px_rgba(190,70,90,0.05)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-50 bg-rose-50/40 px-5 py-3">
                <h2 className="font-mono text-sm font-semibold text-slate-800">{outcome.inputOrderNo}</h2>
                <span className={`rounded-full px-2.5 py-1 text-xs ${available.length > 0 ? "bg-sky-50 text-sky-700" : "bg-slate-100 text-slate-500"}`}>
                  {available.length === 0 ? (outcome.status === "unavailable" ? "票据已有退款任务" : "未找到已开票订单") : available.length === 1 ? "唯一匹配" : `${available.length} 个候选`}
                </span>
              </div>
              {available.length > 0 ? (
                <div className="divide-y divide-slate-100">
                  {available.map((candidate) => {
                    const key = candidateKey(candidate.sourceType, candidate.billDetailId);
                    return (
                      <label key={key} className="flex cursor-pointer gap-3 px-5 py-4 hover:bg-sky-50/40">
                        <input type="radio" name={`refund-${outcome.inputOrderNo}`} checked={selected[outcome.inputOrderNo] === key} onChange={() => setSelected((current) => ({ ...current, [outcome.inputOrderNo]: key }))} className="mt-1 accent-rose-600" />
                        <span className="grid min-w-0 flex-1 gap-x-8 gap-y-2 text-xs text-slate-500 sm:grid-cols-2 lg:grid-cols-4">
                          <span><b className="block font-normal text-slate-400">票据号码</b><span className="font-mono text-slate-700">{candidate.invoiceNo}</span></span>
                          <span><b className="block font-normal text-slate-400">退款订单金额</b><span className="font-semibold text-slate-700">{formatAmount(candidate.refundedAmount)}</span></span>
                          <span><b className="block font-normal text-slate-400">订单明细</b><span className="font-mono text-slate-700">{candidate.sourceType} / {candidate.billDetailId}</span></span>
                          <span><b className="block font-normal text-slate-400">原票据金额</b><span className="text-slate-700">{formatAmount(candidate.invoiceAmount)}</span></span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              ) : <p className="px-5 py-5 text-sm text-slate-400">该输入不会进入本次退款审核。</p>}
            </section>
          );
        })}
      </div>

      <div className="sticky bottom-4 z-10 mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-100 bg-white/95 px-5 py-4 shadow-[0_12px_36px_rgba(120,60,70,0.14)] backdrop-blur">
        <p className="text-sm text-slate-500">已选择 <b className="text-slate-800">{selections.length}</b> 个输入订单号；多个输入命中同一订单时后台只保存一条退款订单。</p>
        <Button type="button" disabled={selections.length === 0 || confirmMutation.isPending} onClick={() => confirmMutation.mutate({ taskId, selections })} className="bg-rose-600 text-white hover:bg-rose-700">
          <CheckCircle2 className="size-4" />{confirmMutation.isPending ? "确认中..." : "确认并提交审核"}
        </Button>
        {confirmMutation.error ? <p className="w-full text-right text-xs text-rose-600">{confirmMutation.error.message}</p> : null}
      </div>
    </section>
  );
}
