import { ArrowLeft, Clock3, RotateCcw } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { createClientUuid } from "../lib/clientUuid";
import { trpc } from "../providers/trpc";

export default function NewRefundRequestPage() {
  const navigate = useNavigate();
  const [lookupMethod, setLookupMethod] = useState<"invoice_no" | "order_no">("invoice_no");
  const [lookupValue, setLookupValue] = useState("");
  const [queued, setQueued] = useState(false);
  const createMutation = trpc.refund.create.useMutation();

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = lookupValue.trim();
    if (!value) return;
    createMutation.mutate({
      idempotencyKey: createClientUuid(),
      lookupMethod,
      lookupValue: value,
    }, {
      onSuccess: () => setQueued(true),
    });
  };

  return (
    <section className="mx-auto max-w-3xl" aria-labelledby="refund-request-title">
      <div className="mb-5 flex items-center gap-3">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="rounded-lg text-slate-500 hover:bg-white hover:text-rose-700"
          onClick={() => navigate("/refunds")}
          aria-label="返回退款红冲列表"
        >
          <ArrowLeft className="size-4" />
        </Button>
        <div>
          <h1 id="refund-request-title" className="text-xl font-semibold tracking-tight text-slate-900">退款</h1>
          <p className="mt-1 text-sm text-slate-500">按票据号码或订单号查找已开票票据，审核时按整张票据红冲。</p>
        </div>
      </div>

      <form onSubmit={submit} className="overflow-hidden rounded-2xl border border-rose-100 bg-white shadow-[0_10px_30px_rgba(190,70,90,0.07)]">
        <div className="border-b border-rose-100 bg-rose-50/60 px-5 py-4 sm:px-6">
          <h2 className="text-base font-semibold text-slate-800">退款查找信息</h2>
        </div>
        <div className="space-y-6 p-5 sm:p-6">
          <fieldset>
            <legend className="mb-3 text-sm font-medium text-slate-700">退款方式</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {([
                ["invoice_no", "票据号码", "按确认开票时生成的票据号码查找"],
                ["order_no", "订单号", "按订单号定位对应整张票据"],
              ] as const).map(([value, label, description]) => (
                <label
                  key={value}
                  className={`cursor-pointer rounded-xl border px-4 py-3 transition ${
                    lookupMethod === value
                      ? "border-rose-300 bg-rose-50 ring-1 ring-rose-200"
                      : "border-slate-200 bg-white hover:border-rose-200"
                  }`}
                >
                  <span className="flex items-center gap-2 text-sm font-medium text-slate-700">
                    <input
                      type="radio"
                      name="lookupMethod"
                      value={value}
                      checked={lookupMethod === value}
                      onChange={() => {
                        setLookupMethod(value);
                        setLookupValue("");
                      }}
                      className="accent-rose-600"
                    />
                    {label}
                  </span>
                  <span className="mt-1 block pl-6 text-xs text-slate-400">{description}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="space-y-2">
            <Label htmlFor="refundLookupValue">
              {lookupMethod === "invoice_no" ? "票据号码" : "订单号"}
            </Label>
            <Input
              id="refundLookupValue"
              value={lookupValue}
              onChange={(event) => setLookupValue(event.target.value)}
              required
              maxLength={100}
              autoComplete="off"
              placeholder={lookupMethod === "invoice_no" ? "例如：20260810235959" : "请输入任一类型订单号"}
              className="h-11 border-rose-100 focus-visible:ring-rose-300"
            />
          </div>

          {createMutation.error ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {createMutation.error.message}
            </div>
          ) : null}

          <div className="flex justify-end">
            <Button
              type="submit"
              disabled={createMutation.isPending || !lookupValue.trim()}
              className="h-10 min-w-28 bg-rose-600 text-white hover:bg-rose-700"
            >
              <RotateCcw className="size-4" aria-hidden="true" />
              {createMutation.isPending ? "提交中..." : "提交退款"}
            </Button>
          </div>
        </div>
      </form>

      {queued ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 px-4" role="dialog" aria-modal="true" aria-labelledby="refund-queued-title">
          <div className="w-full max-w-md rounded-2xl border border-rose-100 bg-white p-6 shadow-2xl">
            <span className="flex size-11 items-center justify-center rounded-full bg-rose-50 text-rose-600 ring-1 ring-inset ring-rose-100">
              <Clock3 className="size-5" aria-hidden="true" />
            </span>
            <h2 id="refund-queued-title" className="mt-4 text-lg font-semibold text-slate-900">退款申请已排队</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">申请已进入后台查找队列，请稍后在退款红冲列表查看匹配结果。</p>
            <div className="mt-6 flex justify-end">
              <Button type="button" className="bg-rose-600 text-white hover:bg-rose-700" onClick={() => navigate("/refunds", { replace: true })}>
                确认
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
