import {
  ArrowLeft,
  CheckCircle2,
  CircleAlert,
  ReceiptText,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { Button } from "../components/ui/button";
import { trpc } from "../providers/trpc";

function formatAmount(amount: number) {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: 2,
  }).format(amount);
}

function formatIdentifiers(values: unknown[]) {
  return values.map((value) => {
    if (!value || typeof value !== "object") return "";
    const item = value as { type?: unknown; value?: unknown; fieldName?: unknown };
    const typeLabels: Record<string, string> = {
      order_no: "订单号",
      other_order_no_1: "其他单号1",
      other_order_no_2: "其他单号2",
    };
    const type = String(item.type || "");
    const identifierValue = String(item.value || "").trim();
    if (!identifierValue) return "";
    const fieldName = String(item.fieldName || "").trim();
    return `${fieldName || typeLabels[type] || type}：${identifierValue}`;
  }).filter(Boolean);
}

function candidateKey(candidate: { sourceType: string; billDetailId: number }) {
  return `${candidate.sourceType}:${candidate.billDetailId}`;
}

export default function InvoiceOrderConfirmationPage() {
  const navigate = useNavigate();
  const { invoiceId } = useParams();
  const requestId = Number(invoiceId);
  const utils = trpc.useUtils();
  const [selectedByInput, setSelectedByInput] = useState<Record<number, string[]>>({});
  const detailQuery = trpc.invoice.detail.useQuery(
    { id: requestId },
    { enabled: Number.isInteger(requestId) && requestId > 0 },
  );
  const detail = detailQuery.data;
  const confirmation = detail?.invoiceMethod === "order" ? detail : undefined;
  const isMatchFailed = confirmation?.status === "match_failed";
  const confirmMutation = trpc.invoice.confirmOrders.useMutation({
    onSuccess: async (confirmed) => {
      await Promise.all([
        utils.invoice.list.invalidate(),
        utils.invoice.detail.invalidate({ id: requestId }),
      ]);
      navigate(confirmed?.status === "pending_review"
        ? `/invoices/${requestId}/review`
        : "/invoices", { replace: true });
    },
  });
  const cancelMutation = trpc.invoice.cancelRequest.useMutation({
    onSuccess: async () => {
      await utils.invoice.list.invalidate();
      navigate("/invoices", { replace: true });
    },
  });

  useEffect(() => {
    setSelectedByInput({});
  }, [requestId]);

  useEffect(() => {
    if (!confirmation) return;
    setSelectedByInput((current) => {
      const next = { ...current };
      for (const input of confirmation.orderInputs) {
        if (Object.prototype.hasOwnProperty.call(next, input.id)) continue;
        const candidates = confirmation.candidates.filter((candidate) => (
          candidate.requestInputId === input.id && candidate.isEligible
        ));
        const selectedIds = candidates
          .filter((candidate) => candidate.isSelected)
          .map(candidateKey);
        next[input.id] = selectedIds.length > 0
          ? selectedIds
          : candidates.length === 1
            ? [candidateKey(candidates[0])]
            : [];
      }
      return next;
    });
  }, [confirmation]);

  const selectedCandidates = useMemo(() => {
    if (!confirmation) return [];
    return confirmation.orderInputs.flatMap((input) => {
      const detailIds = new Set(selectedByInput[input.id] ?? []);
      return confirmation.candidates.filter((candidate) => (
        candidate.requestInputId === input.id
        && candidate.isEligible
        && detailIds.has(candidateKey(candidate))
      ));
    });
  }, [confirmation, selectedByInput]);
  const totalAmount = Array.from(new Map(
    selectedCandidates.map((candidate) => [candidateKey(candidate), candidate.orderAmount]),
  ).values()).reduce((sum, amount) => sum + amount, 0);
  const selectionComplete = Boolean(
    confirmation
    && selectedCandidates.length > 0
    && confirmation.orderInputs.every((input) => {
      const eligibleCandidates = confirmation.candidates.filter((candidate) => (
        candidate.requestInputId === input.id && candidate.isEligible
      ));
      return eligibleCandidates.length === 0 || selectedCandidates.some((candidate) => (
        candidate.requestInputId === input.id
      ));
    }),
  );

  if (!Number.isInteger(requestId) || requestId <= 0) {
    return <Navigate to="/invoices" replace />;
  }
  if (detail?.invoiceMethod === "bank_flow") {
    return <Navigate to={`/invoices/${requestId}/confirm`} replace />;
  }
  if (confirmation?.status === "pending_review") {
    return <Navigate to={`/invoices/${requestId}/review`} replace />;
  }
  if (confirmation
    && confirmation.status !== "pending_confirmation"
    && confirmation.status !== "match_failed") {
    return <Navigate to="/invoices" replace />;
  }
  if (detailQuery.isLoading) {
    return <div className="py-16 text-center text-sm text-slate-500">正在加载订单候选明细...</div>;
  }
  if (detailQuery.error || !confirmation) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700">
        订单候选加载失败：{detailQuery.error?.message || "申请不存在"}
      </div>
    );
  }

  const mutationPending = confirmMutation.isPending || cancelMutation.isPending;
  const hasAnyCandidates = confirmation.candidates.length > 0;

  return (
    <section className="mx-auto max-w-6xl" aria-labelledby="order-confirmation-title">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="rounded-lg text-slate-500 hover:bg-white hover:text-sky-700"
            onClick={() => navigate("/invoices")}
            aria-label="返回开票记录"
          >
            <ArrowLeft className="size-4" />
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 id="order-confirmation-title" className="text-xl font-semibold tracking-tight text-slate-900">
                订单明细确认
              </h1>
              <span className={`rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${
                isMatchFailed
                  ? "bg-rose-50 text-rose-700 ring-rose-200"
                  : "bg-violet-50 text-violet-700 ring-violet-200"
              }`}>
                {isMatchFailed ? "匹配失败" : "待确认"}
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              {isMatchFailed
                ? "部分订单未匹配成功，可勾选已匹配成功的订单明细继续提交审核。"
                : "系统已按填写的订单号匹配候选，请为每个输入选择一条或多条实际订单明细。"}
            </p>
          </div>
        </div>
        <div className="rounded-lg border border-sky-100 bg-white px-3 py-2 text-xs text-slate-500 shadow-sm">
          申请单号：<span className="ml-1 font-mono font-medium text-slate-700">{confirmation.requestNo}</span>
        </div>
      </div>

      {isMatchFailed ? (
        <div className="mb-5 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-700">
          <CircleAlert className="mt-1 size-4 shrink-0" aria-hidden="true" />
          <p>{confirmation.failureMessage || "部分订单未匹配成功，请核对各订单的匹配结果。"}</p>
        </div>
      ) : null}

      <div className="space-y-5">
        {confirmation.orderInputs.map((input, inputIndex) => {
          const candidates = confirmation.candidates.filter((candidate) => candidate.requestInputId === input.id);
          return (
            <section key={input.id} className="overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_10px_30px_rgba(69,135,173,0.06)]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-100 bg-sky-50/60 px-5 py-4">
                <div>
                  <p className="text-xs font-medium text-sky-700">填写的订单号 {inputIndex + 1}</p>
                  <p className="mt-1 font-mono text-sm font-semibold text-slate-800">{input.inputOrderNo}</p>
                </div>
                <span className="text-xs text-slate-500">
                  {candidates.length > 0
                    ? `匹配到 ${candidates.length} 条明细，可多选`
                    : "未匹配到可提交明细"}
                </span>
              </div>
              {candidates.length === 0 ? (
                <div className="p-4">
                  <div className="flex items-start gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-4 text-sm leading-6 text-slate-500">
                    <CircleAlert className="mt-1 size-4 shrink-0 text-slate-400" aria-hidden="true" />
                    <p>
                      {hasAnyCandidates
                        ? "未匹配到最近 24 个月内的订单明细。"
                        : "本次未保存可提交候选，请返回开票记录重新查找。"}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="grid gap-3 p-4 lg:grid-cols-2">
                  {candidates.map((candidate) => {
                    const detailKey = candidateKey(candidate);
                    const selected = (selectedByInput[input.id] ?? []).includes(detailKey);
                    const identifiers = formatIdentifiers(candidate.identifiers);
                    return (
                      <label
                        key={candidate.id}
                        className={`relative rounded-xl border p-4 transition ${
                          !candidate.isEligible
                            ? "cursor-not-allowed border-slate-200 bg-slate-50 opacity-75"
                            : selected
                              ? "cursor-pointer border-sky-400 bg-sky-50 ring-1 ring-sky-200"
                              : "cursor-pointer border-slate-200 hover:border-sky-200"
                        }`}
                      >
                        <input
                          type="checkbox"
                          value={detailKey}
                          checked={selected}
                          disabled={!candidate.isEligible || mutationPending}
                          onChange={(event) => setSelectedByInput((current) => {
                            const currentIds = current[input.id] ?? [];
                            const nextIds = event.target.checked
                              ? Array.from(new Set([...currentIds, detailKey]))
                              : currentIds.filter((currentKey) => currentKey !== detailKey);
                            return { ...current, [input.id]: nextIds };
                          })}
                          className="absolute right-4 top-4 size-4 accent-sky-600"
                        />
                        <div className="pr-8">
                          <div className="flex flex-wrap items-center gap-2">
                            <ReceiptText className="size-4 text-sky-600" aria-hidden="true" />
                            <span className="font-medium text-slate-800">
                              {candidate.ruleName || "订单"} · {candidate.detailPackageType || "-"}
                            </span>
                            {candidate.isEligible ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">
                                <CheckCircle2 className="size-3" />可开票
                              </span>
                            ) : candidate.exclusionCode === "ORDER_ALREADY_INVOICED" ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2 py-0.5 text-xs text-slate-700">
                                <XCircle className="size-3" />已开票
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-xs text-rose-700">
                                <XCircle className="size-3" />不可用
                              </span>
                            )}
                          </div>
                          <p className="mt-3 text-lg font-semibold tabular-nums text-slate-900">{formatAmount(candidate.orderAmount)}</p>
                          <dl className="mt-3 grid gap-2 text-xs text-slate-500 sm:grid-cols-2">
                            <div><dt className="inline text-slate-400">账单日期：</dt><dd className="inline">{candidate.billDate}</dd></div>
                            <div><dt className="inline text-slate-400">明细 ID：</dt><dd className="inline font-mono">{candidate.billDetailId}</dd></div>
                            <div className="sm:col-span-2">
                              <dt className="inline text-slate-400">平台项目名称：</dt>
                              <dd className="inline">{candidate.platformProjectNames.join("、") || "-"}</dd>
                            </div>
                          </dl>
                          {identifiers.length > 0 ? (
                            <div className="mt-3 space-y-1 rounded-lg bg-white/80 px-3 py-2 font-mono text-xs leading-5 text-slate-500">
                              {identifiers.map((identifier) => <p key={identifier}>{identifier}</p>)}
                            </div>
                          ) : null}
                          {!candidate.isEligible ? (
                            <p className="mt-3 flex items-start gap-1.5 text-xs leading-5 text-rose-600">
                              <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                              {candidate.exclusionMessage || "该订单明细当前不可开票"}
                            </p>
                          ) : null}
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>

      <div className="sticky bottom-4 z-10 mt-5 flex flex-wrap items-center gap-4 rounded-2xl border border-sky-100 bg-white/95 px-5 py-4 shadow-[0_12px_36px_rgba(48,93,125,0.14)] backdrop-blur">
        <div className="mr-auto">
          <p className="text-xs text-slate-400">按唯一订单明细去重后的开票金额</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{formatAmount(totalAmount)}</p>
        </div>
        {!isMatchFailed ? (
          <Button
            type="button"
            variant="outline"
            disabled={mutationPending}
            onClick={() => {
              if (window.confirm("确认取消这笔订单开票申请？")) {
                cancelMutation.mutate({ requestId });
              }
            }}
            className="h-10 min-w-24 border-slate-200 bg-white"
          >
            {cancelMutation.isPending ? "取消中..." : "取消申请"}
          </Button>
        ) : null}
        <Button
          type="button"
          disabled={!selectionComplete || mutationPending}
          onClick={() => confirmMutation.mutate({
            requestId,
            selections: selectedCandidates.map((candidate) => ({
              inputOrderNo: candidate.inputOrderNo,
              sourceType: candidate.sourceType,
              billDetailId: candidate.billDetailId,
            })),
          })}
          className="h-10 min-w-28 bg-sky-600 text-white hover:bg-sky-700"
        >
          <CheckCircle2 className="size-4" />
          {confirmMutation.isPending
            ? "确认中..."
            : isMatchFailed
              ? "确认成功订单并提交审核"
              : "确认并提交审核"}
        </Button>
        {confirmMutation.error || cancelMutation.error ? (
          <p className="w-full text-right text-xs text-rose-600">
            {confirmMutation.error?.message || cancelMutation.error?.message}
          </p>
        ) : null}
      </div>
    </section>
  );
}
