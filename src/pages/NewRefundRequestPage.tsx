import { LIST_PAGE_SIZE } from "../lib/listPagination";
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
      utils.refund.list.setData({ page: 1 }, (previous) => previous && ({
        total: previous.total + (previous.items.some((record) => record.id === created.id) ? 0 : 1),
        items: [{ ...created, matchedInputCount: 0, results: [] }, ...previous.items.filter((record) => record.id !== created.id)].slice(0, LIST_PAGE_SIZE),
      }));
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
    <section className="ui-mx-auto-max-w--1280px" aria-labelledby="refund-request-title">
      <div className="page-heading page-heading-spaced">
        <Button type="button" variant="ghost" size="icon" className="page-back-button" onClick={() => navigate("/refunds")} aria-label="返回退款红冲列表">
          <ArrowLeft className="icon-small" aria-hidden="true" />
        </Button>
        <h1 id="refund-request-title" className="page-title">批量退款</h1>
        <p className="page-heading-description">单笔退款按只填写一个订单号的批量任务处理，查找完成后按匹配票据直接进入待审核。</p>
      </div>

      <form onSubmit={submit} className="new-refund-request-form">
        <div className="new-refund-request-container">
          <h2 className="section-title">退款订单号</h2>
        </div>
        <div className="new-refund-request-container-space-y-5">
          <div className="ui-space-y-2">
            <div className="new-refund-request-row">
              <Label htmlFor="refundOrderNos">订单号（每行一个，也可用逗号或分号分隔）</Label>
              <span className={`ui-text-xs ${orderNos.length > 100 ? "ui-text-rose-600" : "ui-text-slate-400"}`}>{orderNos.length}/100</span>
            </div>
            <textarea
              id="refundOrderNos"
              value={rawOrderNos}
              onChange={(event) => setRawOrderNos(event.target.value)}
              rows={12}
              required
              autoComplete="off"
              placeholder={"订单号A\n订单号B\n订单号C"}
              className="new-refund-request-textarea"
            />
            <p className="help-text">系统会去除空行和重复值；每个订单号最长100个字符。</p>
          </div>

          {orderNos.length > 100 || hasTooLongValue ? (
            <div className="new-refund-request-container-rounded-lg">
              {orderNos.length > 100 ? "单次最多提交100个不同订单号。" : "存在超过100个字符的订单号。"}
            </div>
          ) : null}
          {createMutation.error && dialogState === "idle" ? (
            <div className="new-refund-request-container-rounded-lg">{createMutation.error.message}</div>
          ) : null}

          <div className="ui-flex-justify-end">
            <Button type="submit" disabled={createMutation.isPending || orderNos.length === 0 || orderNos.length > 100 || hasTooLongValue} className="new-refund-request-button-h-10">
              <RotateCcw className="icon-small" aria-hidden="true" />
              {createMutation.isPending ? "提交中..." : `提交 ${orderNos.length || ""} 个订单`}
            </Button>
          </div>
        </div>
      </form>

      {dialogState !== "idle" ? (
        <div className="new-refund-request-row-fixed" role="dialog" aria-modal="true" aria-labelledby="refund-queued-title">
          <div className="new-refund-request-container-w-full">
            <span className={`new-refund-request-badge ${dialogState === "error" ? "dashboard-icon-bg-rose-100" : "new-refund-request-label"}`}>
              {dialogState === "error" ? <AlertCircle className="icon-medium" aria-hidden="true" /> : <Clock3 className={`icon-medium ${dialogState === "submitting" ? "ui-animate-pulse" : ""}`} aria-hidden="true" />}
            </span>
            <h2 id="refund-queued-title" className="section-title ui-mt-4">
              {dialogState === "submitting" ? "正在提交退款任务" : dialogState === "queued" ? "退款任务已排队" : "退款任务提交失败"}
            </h2>
            <p className="new-refund-request-p">
              {dialogState === "submitting"
                ? "请稍候，系统正在保存任务并确认已进入查找队列。"
                : dialogState === "queued"
                  ? "任务已保存为“排队中”。后台查找完成后，匹配到的票据将直接进入待审核。"
                  : createMutation.error?.message || "提交过程中发生异常，请重试。"}
            </p>
            {dialogState === "queued" ? (
              <div className="invoice-flow-confirmation-row-mt-6-flex">
                <Button type="button" className="new-refund-request-button-bg-rose-600" onClick={() => navigate("/refunds", { replace: true })}>确认</Button>
              </div>
            ) : null}
            {dialogState === "error" ? (
              <div className="invoice-flow-confirmation-row-mt-6">
                <Button type="button" variant="outline" onClick={() => setDialogState("idle")}>关闭</Button>
                <Button type="button" disabled={!pendingSubmission || createMutation.isPending} className="new-refund-request-button-bg-rose-600" onClick={() => pendingSubmission && void submitRequest(pendingSubmission)}>重试</Button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
