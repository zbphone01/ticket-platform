import InvoiceStatusBadge from "../components/InvoiceStatusBadge";
import { InvoiceConfirmationActions } from "../components/InvoiceConfirmationActions";
import { InvoiceConfirmationDialog } from "../components/InvoiceConfirmationDialog";
import {
  ArrowLeft,
  CheckCircle2,
  CircleAlert,
  ReceiptText,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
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
  const cancelDialog = useRef<HTMLDialogElement>(null);
  const confirmDialog = useRef<HTMLDialogElement>(null);
  const detailQuery = trpc.invoice.detail.useQuery(
    { id: requestId },
    { enabled: Number.isInteger(requestId) && requestId > 0 },
  );
  const detail = detailQuery.data;
  const confirmation = detail?.invoiceMethod === "order" ? detail : undefined;
  const isMatchFailed = confirmation?.status === "match_failed";
  const confirmMutation = trpc.invoice.confirmOrders.useMutation({
    onSuccess: async (confirmed) => {
      navigate(isMatchFailed && confirmed?.status === "pending_review"
        ? `/invoices/${requestId}/review`
        : "/invoices", { replace: true });
      await Promise.all([
        utils.invoice.list.invalidate(),
        utils.invoice.detail.invalidate({ id: requestId }),
      ]);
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
  if (detail?.invoiceMethod === "gongyi_baobei") return <Navigate to={`/invoices/${requestId}/gongyi-baobei-confirm`} replace />;
  if (detail?.invoiceMethod === "bytedance") return <Navigate to={`/invoices/${requestId}/bytedance-confirm`} replace />;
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
    return <div className="feedback-loading">正在加载订单候选明细...</div>;
  }
  if (detailQuery.error || !confirmation) {
    return (
      <div className="feedback-error">
        订单候选加载失败：{detailQuery.error?.message || "申请不存在"}
      </div>
    );
  }

  const mutationPending = confirmMutation.isPending || cancelMutation.isPending;
  const hasAnyCandidates = confirmation.candidates.length > 0;
  const submitForReview = () => {
    if (!selectionComplete || mutationPending) return;
    confirmMutation.mutate({
      requestId,
      selections: selectedCandidates.map((candidate) => ({
        inputOrderNo: candidate.inputOrderNo,
        sourceType: candidate.sourceType,
        billDetailId: candidate.billDetailId,
      })),
    });
  };

  return (
    <section aria-labelledby="order-confirmation-title">
      <div className="invoice-flow-confirmation-row">
        <div className="page-heading">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="page-back-button"
            onClick={() => navigate("/invoices")}
            aria-label="返回开票记录"
          >
            <ArrowLeft className="icon-small" aria-hidden="true" />
          </Button>
          <div className="page-heading-title-row">
            <h1 id="order-confirmation-title" className="page-title">
              {isMatchFailed ? "订单明细确认" : "订单明细开票"}
            </h1>
            <InvoiceStatusBadge status={confirmation.status} />
          </div>
          {isMatchFailed && (
            <p className="page-heading-description">
              部分订单未匹配成功，可勾选已匹配成功的订单明细继续提交审核。
            </p>
          )}
        </div>
        <div className="invoice-flow-confirmation-container-rounded-lg">
          申请单号：<span className="invoice-flow-confirmation-label-ml-1">{confirmation.requestNo}</span>
        </div>
      </div>

      {isMatchFailed ? (
        <div className="invoice-order-confirmation-row">
          <CircleAlert className="invoice-order-confirmation-circle-alert" aria-hidden="true" />
          <p>{confirmation.failureMessage || "部分订单未匹配成功，请核对各订单的匹配结果。"}</p>
        </div>
      ) : null}

      <div className="ui-space-y-5">
        {confirmation.orderInputs.map((input, inputIndex) => {
          const candidates = confirmation.candidates.filter((candidate) => candidate.requestInputId === input.id);
          return (
            <section key={input.id} className="invoice-applicant-information-section">
              <div className="invoice-order-confirmation-row-flex">
                <div>
                  <p className="invoice-order-confirmation-p">填写的订单号 {inputIndex + 1}</p>
                  <p className="invoice-order-confirmation-p-mt-1">{input.inputOrderNo}</p>
                </div>
                {(candidates.length > 0 || isMatchFailed) && (
                  <span className="ui-text-xs-text-slate-500">
                    {candidates.length > 0
                      ? `匹配到 ${candidates.length} 条明细，可多选`
                      : "未匹配到可提交明细"}
                  </span>
                )}
              </div>
              {candidates.length === 0 ? (
                <div className="ui-p-4">
                  <div className="invoice-order-confirmation-row-flex-items-start">
                    <CircleAlert className="invoice-order-confirmation-circle-alert-mt-1" aria-hidden="true" />
                    <p>
                      {isMatchFailed && !hasAnyCandidates
                        ? "本次未保存可提交候选，请返回开票记录重新查找。"
                        : "该订单明细无匹配结果"}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="invoice-order-confirmation-grid">
                  {candidates.map((candidate) => {
                    const detailKey = candidateKey(candidate);
                    const selected = (selectedByInput[input.id] ?? []).includes(detailKey);
                    const identifiers = formatIdentifiers(candidate.identifiers);
                    return (
                      <label
                        key={candidate.id}
                        className={`invoice-order-confirmation-label-relative ${
                          !candidate.isEligible
                            ? "invoice-order-confirmation-label-cursor-not-allowed"
                            : selected
                              ? "invoice-order-confirmation-label-cursor-pointer"
                              : "invoice-order-confirmation-label-cursor-pointer-border-slate-200"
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
                          className="invoice-order-confirmation-input"
                        />
                        <div className="ui-pr-8">
                          <div className="invoice-order-confirmation-row-flex-flex-wrap">
                            <ReceiptText className="ui-size-4-text-sky-600" aria-hidden="true" />
                            <span className="ui-font-medium-text-slate-800">
                              {candidate.ruleName || "订单"} · {candidate.detailPackageType || "-"}
                            </span>
                            {candidate.isEligible ? (
                              <span className="invoice-order-confirmation-badge">
                                <CheckCircle2 className="ui-size-3" />可开票
                              </span>
                            ) : candidate.exclusionCode === "ORDER_ALREADY_INVOICED" ? (
                              <span className="invoice-order-confirmation-badge-inline-flex">
                                <XCircle className="ui-size-3" />已开票
                              </span>
                            ) : (
                              <span className="invoice-order-confirmation-badge-inline-flex-items-center">
                                <XCircle className="ui-size-3" />不可用
                              </span>
                            )}
                          </div>
                          <p className="invoice-order-confirmation-p-mt-3">{formatAmount(candidate.orderAmount)}</p>
                          <dl className="invoice-order-confirmation-dl">
                            <div><dt className="ui-inline-text-slate-400">账单日期：</dt><dd className="ui-inline">{candidate.billDate}</dd></div>
                            <div><dt className="ui-inline-text-slate-400">明细 ID：</dt><dd className="ui-inline-font-mono">{candidate.billDetailId}</dd></div>
                            <div className="ui-sm-col-span-2">
                              <dt className="ui-inline-text-slate-400">平台项目名称：</dt>
                              <dd className="ui-inline">{candidate.platformProjectNames.join("、") || "-"}</dd>
                            </div>
                          </dl>
                          {identifiers.length > 0 ? (
                            <div className="invoice-order-confirmation-container">
                              {identifiers.map((identifier) => <p key={identifier}>{identifier}</p>)}
                            </div>
                          ) : null}
                          {!candidate.isEligible ? (
                            <p className="invoice-order-confirmation-p-mt-3-flex">
                              <CircleAlert className="invoice-order-confirmation-circle-alert-mt-0-5" />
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

      <InvoiceConfirmationActions
        description={isMatchFailed
          ? "按唯一订单明细去重后的开票金额"
          : "选中订单明细后将预占本次开票金额，并进入待审核状态。"}
        amount={isMatchFailed ? formatAmount(totalAmount) : undefined}
        cancelLabel="取消开票"
        confirmLabel={isMatchFailed ? "确认成功订单并提交审核" : "送审开票请求"}
        confirming={confirmMutation.isPending}
        cancelling={cancelMutation.isPending}
        confirmDisabled={!selectionComplete}
        error={confirmMutation.error?.message || cancelMutation.error?.message}
        onCancel={isMatchFailed ? undefined : () => {
          cancelMutation.reset();
          cancelDialog.current?.showModal();
        }}
        onConfirm={isMatchFailed ? submitForReview : () => {
          confirmMutation.reset();
          confirmDialog.current?.showModal();
        }}
      />
      {!isMatchFailed && (
        <>
          <InvoiceConfirmationDialog
            dialogRef={cancelDialog}
            action="cancel"
            busy={mutationPending}
            onConfirm={() => cancelMutation.mutate({ requestId })}
          />
          <InvoiceConfirmationDialog
            dialogRef={confirmDialog}
            action="submit"
            busy={mutationPending}
            onConfirm={submitForReview}
          />
        </>
      )}
    </section>
  );
}
