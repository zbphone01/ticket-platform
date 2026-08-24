import { AlertCircle, ArrowLeft, Clock3, RotateCcw } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { Button } from "../components/ui/button";
import { Label } from "../components/ui/label";
import { createClientUuid } from "../lib/clientUuid";
import { trpc } from "../providers/trpc";

function parseOrderNos(value: string) {
  return Array.from(new Set(value.split(/[\n,，;；]+/).map((item) => item.trim()).filter(Boolean)));
}

export default function NewRefundRequestPage() {
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const [rawOrderNos, setRawOrderNos] = useState("");
  const [dialogState, setDialogState] = useState<"idle" | "submitting" | "queued" | "error">("idle");
  const [pendingSubmission, setPendingSubmission] = useState<{ idempotencyKey: string; orderNos: string[] } | null>(null);
  const orderNos = useMemo(() => parseOrderNos(rawOrderNos), [rawOrderNos]);
  const hasTooLongValue = orderNos.some((value) => value.length > 100);
  const createMutation = trpc.refund.create.useMutation();

  const submitRequest = async (submission: { idempotencyKey: string; orderNos: string[] }) => {
    setDialogState("submitting");
    try {
      const created = await createMutation.mutateAsync(submission);
      utils.refund.list.setData(undefined, (records) => [
        { ...created, matchedInputCount: 0, results: [] },
        ...(records ?? []).filter((record) => record.id !== created.id),
      ].slice(0, 500));
      void utils.refund.list.invalidate();
      setDialogState("queued");
    } catch {
      setDialogState("error");
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (orderNos.length === 0 || orderNos.length > 100 || hasTooLongValue) return;
    const submission = pendingSubmission
      && pendingSubmission.orderNos.length === orderNos.length
      && pendingSubmission.orderNos.every((orderNo, index) => orderNo === orderNos[index])
      ? pendingSubmission
      : { idempotencyKey: createClientUuid(), orderNos };
    setPendingSubmission(submission);
    void submitRequest(submission);
  };

  return (
    <section className="mx-auto max-w-3xl" aria-labelledby="refund-request-title">
      <div className="mb-5 flex items-center gap-3">
        <Button type="button" variant="ghost" size="icon" className="rounded-lg text-slate-500 hover:bg-white hover:text-rose-700" onClick={() => navigate("/refunds")} aria-label="返回退款红冲列表">
          <ArrowLeft className="size-4" />
        </Button>
        <div>
          <h1 id="refund-request-title" className="text-xl font-semibold tracking-tight text-slate-900">批量退款</h1>
          <p className="mt-1 text-sm text-slate-500">单笔退款按只填写一个订单号的批量任务处理，查找完成后按匹配票据直接进入待审核。</p>
        </div>
      </div>

      <form onSubmit={submit} className="overflow-hidden rounded-2xl border border-rose-100 bg-white shadow-[0_10px_30px_rgba(190,70,90,0.07)]">
        <div className="border-b border-rose-100 bg-rose-50/60 px-5 py-4 sm:px-6">
          <h2 className="text-base font-semibold text-slate-800">退款订单号</h2>
        </div>
        <div className="space-y-5 p-5 sm:p-6">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="refundOrderNos">订单号（每行一个，也可用逗号或分号分隔）</Label>
              <span className={`text-xs ${orderNos.length > 100 ? "text-rose-600" : "text-slate-400"}`}>{orderNos.length}/100</span>
            </div>
            <textarea
              id="refundOrderNos"
              value={rawOrderNos}
              onChange={(event) => setRawOrderNos(event.target.value)}
              rows={12}
              required
              autoComplete="off"
              placeholder={"订单号A\n订单号B\n订单号C"}
              className="w-full resize-y rounded-lg border border-rose-100 bg-white px-3 py-3 font-mono text-sm outline-none transition focus:border-rose-300 focus:ring-2 focus:ring-rose-200"
            />
            <p className="text-xs leading-5 text-slate-400">系统会去除空行和重复值；每个订单号最长100个字符。</p>
          </div>

          {orderNos.length > 100 || hasTooLongValue ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {orderNos.length > 100 ? "单次最多提交100个不同订单号。" : "存在超过100个字符的订单号。"}
            </div>
          ) : null}
          {createMutation.error && dialogState === "idle" ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{createMutation.error.message}</div>
          ) : null}

          <div className="flex justify-end">
            <Button type="submit" disabled={createMutation.isPending || orderNos.length === 0 || orderNos.length > 100 || hasTooLongValue} className="h-10 min-w-32 bg-rose-600 text-white hover:bg-rose-700">
              <RotateCcw className="size-4" aria-hidden="true" />
              {createMutation.isPending ? "提交中..." : `提交 ${orderNos.length || ""} 个订单`}
            </Button>
          </div>
        </div>
      </form>

      {dialogState !== "idle" ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 px-4" role="dialog" aria-modal="true" aria-labelledby="refund-queued-title">
          <div className="w-full max-w-md rounded-2xl border border-rose-100 bg-white p-6 shadow-2xl">
            <span className={`flex size-11 items-center justify-center rounded-full ring-1 ring-inset ${dialogState === "error" ? "bg-rose-100 text-rose-700 ring-rose-200" : "bg-rose-50 text-rose-600 ring-rose-100"}`}>
              {dialogState === "error" ? <AlertCircle className="size-5" aria-hidden="true" /> : <Clock3 className={`size-5 ${dialogState === "submitting" ? "animate-pulse" : ""}`} aria-hidden="true" />}
            </span>
            <h2 id="refund-queued-title" className="mt-4 text-lg font-semibold text-slate-900">
              {dialogState === "submitting" ? "正在提交退款任务" : dialogState === "queued" ? "退款任务已排队" : "退款任务提交失败"}
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              {dialogState === "submitting"
                ? "请稍候，系统正在保存任务并确认已进入查找队列。"
                : dialogState === "queued"
                  ? "任务已保存为“排队中”。后台查找完成后，匹配到的票据将直接进入待审核。"
                  : createMutation.error?.message || "提交过程中发生异常，请重试。"}
            </p>
            {dialogState === "queued" ? (
              <div className="mt-6 flex justify-end">
                <Button type="button" className="bg-rose-600 text-white hover:bg-rose-700" onClick={() => navigate("/refunds", { replace: true })}>确认</Button>
              </div>
            ) : null}
            {dialogState === "error" ? (
              <div className="mt-6 flex justify-end gap-3">
                <Button type="button" variant="outline" onClick={() => setDialogState("idle")}>关闭</Button>
                <Button type="button" disabled={!pendingSubmission || createMutation.isPending} className="bg-rose-600 text-white hover:bg-rose-700" onClick={() => pendingSubmission && void submitRequest(pendingSubmission)}>重试</Button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
