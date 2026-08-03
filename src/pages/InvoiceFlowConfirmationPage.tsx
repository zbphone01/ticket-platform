import {
  AlertTriangle,
  ArrowLeft,
  BadgeDollarSign,
  Building2,
  CalendarClock,
  CheckCircle2,
  CircleDollarSign,
  Landmark,
  Link2,
  MapPin,
  MessageSquareText,
  ReceiptText,
  Search,
  ShieldQuestion,
  UserRound,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { trpc } from "../providers/trpc";

const fieldClassName = "h-10 border-sky-100 bg-white focus-visible:border-sky-400 focus-visible:ring-sky-100";

function RequiredMark() {
  return <span className="text-rose-500" aria-hidden="true">*</span>;
}

function FormField({
  id,
  label,
  required = true,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-slate-700">
        {label}
        {required ? <RequiredMark /> : <span className="ml-1.5 text-xs font-normal text-slate-400">选填</span>}
      </Label>
      {children}
    </div>
  );
}

function formatAmount(amount: number) {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: 2,
  }).format(amount);
}

function formatRequestedAmount(
  amountMode: "specified" | "full_available" | "unspecified",
  requestedAmount: number,
) {
  if (amountMode === "unspecified") return "-";
  if (amountMode === "full_available") {
    return requestedAmount > 0
      ? `${formatAmount(requestedAmount)}（流水剩余全额）`
      : "到账可开票全额（选择流水后确定）";
  }
  return formatAmount(requestedAmount);
}

function displayValue(value: string | null | undefined) {
  return value || "-";
}

function isSelectableCandidate(candidate: {
  isEligible: boolean;
  exclusionCode: string | null;
}, isFuzzyLookup: boolean) {
  return candidate.isEligible
    || (isFuzzyLookup && candidate.exclusionCode === "FLOW_NOT_RECOGNIZED");
}

export default function InvoiceFlowConfirmationPage() {
  const navigate = useNavigate();
  const { invoiceId } = useParams();
  const requestId = Number(invoiceId);
  const utils = trpc.useUtils();
  const detailQuery = trpc.invoice.detail.useQuery(
    { id: requestId },
    { enabled: Number.isInteger(requestId) && requestId > 0 },
  );
  const [selectedBankFlowId, setSelectedBankFlowId] = useState<number | null>(null);
  const [confirmErrorMessage, setConfirmErrorMessage] = useState<string | null>(null);
  const [showCancelConfirmation, setShowCancelConfirmation] = useState(false);
  const [cancelErrorMessage, setCancelErrorMessage] = useState("");
  const confirmMutation = trpc.invoice.confirmFlow.useMutation({
    onMutate: () => {
      setConfirmErrorMessage(null);
    },
    onSuccess: async () => {
      navigate("/invoices", { replace: true });
      await Promise.all([
        utils.invoice.list.invalidate(),
        utils.invoice.detail.invalidate({ id: requestId }),
      ]);
    },
    onError: (error) => {
      const isUnrecognizedFlow = error.message.includes("不是已认账状态")
        || error.message.includes("未认账");
      setConfirmErrorMessage(
        isUnrecognizedFlow
          ? "所选流水未认账，不支持选择为开票流水"
          : error.message,
      );
    },
  });
  const cancelMutation = trpc.invoice.cancelRequest.useMutation({
    onMutate: () => {
      setCancelErrorMessage("");
    },
    onSuccess: async () => {
      setShowCancelConfirmation(false);
      navigate("/invoices", { replace: true });
      await Promise.all([
        utils.invoice.list.invalidate(),
        utils.invoice.detail.invalidate({ id: requestId }),
      ]);
    },
    onError: (error) => {
      setCancelErrorMessage(error.message);
    },
  });
  const detail = detailQuery.data;
  const confirmation = detail?.invoiceMethod === "bank_flow" ? detail : undefined;
  const isFuzzyLookup = confirmation?.lookupMode === "fuzzy";
  const candidates = confirmation?.candidates ?? [];

  function handleConfirm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedBankFlowId || !confirmation) return;

    if (!isFuzzyLookup) {
      confirmMutation.mutate({ requestId, bankFlowId: selectedBankFlowId });
      return;
    }

    const formData = new FormData(event.currentTarget);
    const amountInput = String(formData.get("amount") || "").trim();
    confirmMutation.mutate({
      requestId,
      bankFlowId: selectedBankFlowId,
      supplement: {
        amountMode: amountInput ? "specified" : "full_available",
        requestedAmount: amountInput ? Number(amountInput) : undefined,
        title: String(formData.get("title") || ""),
        taxNo: String(formData.get("taxNo") || ""),
        applicantPhone: String(formData.get("applicantPhone") || ""),
        applicantEmail: String(formData.get("applicantEmail") || ""),
        mailingAddress: String(formData.get("mailingAddress") || ""),
        remarks: String(formData.get("remarks") || ""),
      },
    });
  }

  useEffect(() => {
    if (selectedBankFlowId === null) {
      const initialCandidate = candidates.find((candidate) =>
        candidate.isSelected && isSelectableCandidate(candidate, isFuzzyLookup)
      ) ?? candidates.find((candidate) => isSelectableCandidate(candidate, isFuzzyLookup));
      if (initialCandidate) setSelectedBankFlowId(initialCandidate.bankFlowId);
    }
  }, [candidates, isFuzzyLookup, selectedBankFlowId]);

  useEffect(() => {
    if (!confirmErrorMessage) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConfirmErrorMessage(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [confirmErrorMessage]);

  useEffect(() => {
    if (!showCancelConfirmation) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !cancelMutation.isPending) {
        setShowCancelConfirmation(false);
        setCancelErrorMessage("");
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [cancelMutation.isPending, showCancelConfirmation]);

  if (!Number.isInteger(requestId) || requestId <= 0) {
    return <Navigate to="/invoices" replace />;
  }
  if (detail?.invoiceMethod === "order") {
    return <Navigate to={`/invoices/${requestId}/order-confirm`} replace />;
  }
  if (confirmation?.status === "pending_review") {
    return <Navigate to={`/invoices/${requestId}/review`} replace />;
  }
  if (confirmation && confirmation.status !== "pending_confirmation") {
    return <Navigate to="/invoices" replace />;
  }

  if (detailQuery.isLoading) {
    return <div className="py-16 text-center text-sm text-slate-500">正在加载候选银行流水...</div>;
  }
  if (detailQuery.error || !confirmation) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700">
        候选流水加载失败：{detailQuery.error?.message || "开票申请不存在"}
      </div>
    );
  }

  return (
    <section className="mx-auto max-w-[1280px]" aria-labelledby="flow-confirmation-title">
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
              <h1
                id="flow-confirmation-title"
                className="text-xl font-semibold tracking-tight text-slate-900"
              >
                银行流水确认
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-50 px-2.5 py-1 text-xs font-medium text-violet-700 ring-1 ring-inset ring-violet-200">
                <ShieldQuestion className="size-3.5" aria-hidden="true" />
                待确认
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              {confirmation.lookupMode === "fuzzy"
                ? "流水查找已完成，请核对候选记录并补录票据申请信息。"
                : "当前申请匹配到多条可用银行流水，请人工核对并选择对应记录。"}
            </p>
          </div>
        </div>
        <div className="rounded-lg border border-sky-100 bg-white px-3 py-2 text-xs text-slate-500 shadow-sm">
          确认单号：
          <span className="ml-1 font-mono font-medium text-slate-700">
            {confirmation.requestNo}
          </span>
        </div>
      </div>

      <section
        className="overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_10px_30px_rgba(69,135,173,0.06)]"
        aria-labelledby="application-information-heading"
      >
        <div className="border-b border-sky-100 bg-sky-50/50 px-5 py-4 sm:px-6">
          <h2
            id="application-information-heading"
            className="flex items-center gap-2 text-base font-semibold text-slate-800"
          >
            <ReceiptText className="size-4 text-sky-600" aria-hidden="true" />
            流水开票申请信息
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            核对申请提交内容与本次银行流水查找条件。
          </p>
        </div>

        <div className="grid gap-5 p-5 sm:p-6 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
            <div className="mb-4 flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-lg bg-white text-slate-500 ring-1 ring-inset ring-slate-200">
                <UserRound className="size-4" aria-hidden="true" />
              </span>
              <h3 className="text-sm font-semibold text-slate-800">申请提交信息</h3>
            </div>
            <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
              {[
                ["申请时间", confirmation.submittedAt],
                ["申请来源", "人工开票"],
                ["申请人", confirmation.applicantName],
                ["开票方式", "流水开票"],
                ["票据抬头", displayValue(confirmation.title)],
                [
                  "申请开票金额",
                  formatRequestedAmount(confirmation.amountMode, confirmation.requestedAmount),
                ],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-slate-400">{label}</dt>
                  <dd className={`mt-1 text-sm text-slate-700 ${label.includes("金额") ? "font-semibold tabular-nums text-slate-900" : ""}`}>
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex size-8 items-center justify-center rounded-lg bg-white text-sky-600 ring-1 ring-inset ring-sky-100">
                  <Search className="size-4" aria-hidden="true" />
                </span>
                <h3 className="text-sm font-semibold text-slate-800">本次查找条件</h3>
              </div>
              <span className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-sky-700 ring-1 ring-inset ring-sky-200">
                {confirmation.lookupMode === "fuzzy"
                  ? "模糊查找"
                  : confirmation.lookupMethod === "account_name_date"
                    ? "通过到账户名查找"
                    : "通过流水号查找"}
              </span>
            </div>
            <dl className="space-y-4">
              {confirmation.lookupMode === "fuzzy" ? (
                <>
                  <div>
                    <dt className="text-xs text-slate-400">到账月份</dt>
                    <dd className="mt-1 font-mono text-xs text-slate-700">{displayValue(confirmation.arrivalMonth)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-400">到账户名关键字</dt>
                    <dd className="mt-1 text-sm text-slate-700">{displayValue(confirmation.accountName)}</dd>
                  </div>
                </>
              ) : confirmation.lookupMethod === "account_name_date" ? (
                <>
                  <div>
                    <dt className="text-xs text-slate-400">到账日期</dt>
                    <dd className="mt-1 font-mono text-xs text-slate-700">{displayValue(confirmation.arrivalDate)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-400">到账户名</dt>
                    <dd className="mt-1 text-sm text-slate-700">{displayValue(confirmation.accountName)}</dd>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <dt className="text-xs text-slate-400">银行</dt>
                    <dd className="mt-1 text-sm text-slate-700">{displayValue(confirmation.bankName)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-400">流水号</dt>
                    <dd className="mt-1 font-mono text-xs text-slate-700">{displayValue(confirmation.referenceNo)}</dd>
                  </div>
                </>
              )}
            </dl>
            <div className="mt-5 flex items-start gap-2 rounded-lg border border-sky-200 bg-white/80 px-3 py-2.5 text-xs leading-5 text-sky-800">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-sky-600" aria-hidden="true" />
              <p>
                {confirmation.lookupMode === "fuzzy"
                  ? "银行流水查找已完成，请在下方选择对应流水并补录票据申请信息。"
                  : `多条银行流水符合条件，请在下方选择。确认时系统会重新校验剩余可开票金额${
                    confirmation.amountMode === "full_available" ? "，并按该余额全额预占。" : "。"
                  }`}
              </p>
            </div>
          </div>
        </div>
      </section>

      <form onSubmit={handleConfirm}>
        <section
          className="mt-5 overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_10px_30px_rgba(69,135,173,0.06)]"
          aria-labelledby="candidate-flow-heading"
        >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-100 bg-sky-50/50 px-5 py-4 sm:px-6">
          <div>
            <h2
              id="candidate-flow-heading"
              className="flex items-center gap-2 text-base font-semibold text-slate-800"
            >
              <Landmark className="size-4 text-sky-600" aria-hidden="true" />
              候选银行流水
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              待审、开票中和已开票金额已从可开票余额中扣除。
            </p>
          </div>
          <span className="rounded-full bg-white px-3 py-1.5 text-xs font-medium text-slate-600 ring-1 ring-inset ring-sky-100">
            匹配到 {candidates.length} 条结果
          </span>
        </div>

        <fieldset className="space-y-3 p-5 sm:p-6">
          <legend className="sr-only">选择候选银行流水</legend>
          {candidates.map((candidate) => {
            const selectable = isSelectableCandidate(candidate, isFuzzyLookup);
            const waitingRecognition = candidate.exclusionCode === "FLOW_NOT_RECOGNIZED";
            const detailRecognition = candidate.exclusionCode === "FLOW_DETAIL_RECOGNITION";
            return (
              <label
                key={candidate.bankFlowId}
                htmlFor={`flow-${candidate.bankFlowId}`}
                className={`group block rounded-xl border p-4 transition sm:p-5 ${
                  selectable
                    ? "cursor-pointer border-slate-200 bg-white hover:border-sky-300 hover:bg-sky-50/20 has-[:checked]:border-sky-500 has-[:checked]:bg-sky-50/60 has-[:checked]:shadow-[0_8px_24px_rgba(14,165,233,0.08)] has-[:checked]:ring-1 has-[:checked]:ring-sky-200"
                    : "cursor-not-allowed border-slate-200 bg-slate-50/70 opacity-75"
                }`}
              >
                <input
                  id={`flow-${candidate.bankFlowId}`}
                  name="flowCandidate"
                  type="radio"
                  disabled={!selectable}
                  checked={selectedBankFlowId === candidate.bankFlowId}
                  onChange={() => setSelectedBankFlowId(candidate.bankFlowId)}
                  className="peer sr-only"
                />
                <div className="flex items-start gap-4">
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2 border-slate-300 bg-white transition group-has-[:checked]:border-sky-600">
                    <span className="size-2 rounded-full bg-sky-600 opacity-0 transition group-has-[:checked]:opacity-100" />
                  </span>
                  <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-slate-500 ring-1 ring-inset ring-slate-200 group-has-[:checked]:bg-sky-600 group-has-[:checked]:text-white group-has-[:checked]:ring-sky-600">
                        <Landmark className="size-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-800">{candidate.bankName}</p>
                        <p className="mt-0.5 truncate font-mono text-xs text-slate-400">
                          {candidate.referenceNo}
                        </p>
                      </div>
                    </div>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${
                      candidate.isEligible
                        ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                        : waitingRecognition
                          ? "bg-amber-50 text-amber-700 ring-amber-200"
                          : detailRecognition
                            ? "bg-rose-50 text-rose-700 ring-rose-200"
                          : "bg-slate-100 text-slate-500 ring-slate-200"
                    }`}>
                      {waitingRecognition
                        ? isFuzzyLookup
                          ? "未认账，选择后等待认账"
                          : "未认账，暂不可选择"
                        : detailRecognition
                          ? "明细认账，不支持流水开票"
                        : !candidate.isEligible
                          ? candidate.exclusionMessage || "当前不可选择"
                          : confirmation.amountMode === "unspecified"
                            ? "可选择并补录申请信息"
                            : confirmation.amountMode === "full_available"
                              ? "可按余额全额开票"
                              : "余额满足申请金额"}
                    </span>
                  </div>

                  <dl className="mt-4 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                    <div>
                      <dt className="flex items-center gap-1.5 text-xs text-slate-400">
                        <CalendarClock className="size-3.5" aria-hidden="true" />
                        到账时间
                      </dt>
                      <dd className="mt-1 font-mono text-xs text-slate-700">{candidate.transactionTime}</dd>
                    </div>
                    <div>
                      <dt className="flex items-center gap-1.5 text-xs text-slate-400">
                        <Link2 className="size-3.5" aria-hidden="true" />
                        到账户名
                      </dt>
                      <dd className="mt-1 text-sm text-slate-700">{candidate.counterpartyName || "-"}</dd>
                    </div>
                    {[
                      ["到账金额", candidate.flowAmount],
                      ["已待审金额", candidate.pendingAmount],
                      ["已开票金额", candidate.invoicedAmount],
                      ["可开票金额", candidate.availableAmount],
                    ].map(([label, amount]) => (
                      <div key={label}>
                        <dt className="flex items-center gap-1.5 text-xs text-slate-400">
                          <CircleDollarSign className="size-3.5" aria-hidden="true" />
                          {label}
                        </dt>
                        <dd className={`mt-1 text-sm tabular-nums ${label === "可开票金额" ? "font-semibold text-slate-900" : "text-slate-700"}`}>
                          {formatAmount(Number(amount))}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  </div>
                </div>
              </label>
            );
          })}
        </fieldset>
        </section>

        {isFuzzyLookup ? (
          <section
            className="mt-5 overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_10px_30px_rgba(69,135,173,0.06)]"
            aria-labelledby="ticket-application-information-heading"
          >
            <div className="border-b border-sky-100 bg-sky-50/50 px-5 py-4 sm:px-6">
              <h2
                id="ticket-application-information-heading"
                className="flex items-center gap-2 text-base font-semibold text-slate-800"
              >
                <ReceiptText className="size-4 text-sky-600" aria-hidden="true" />
                票据申请信息
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                补录开票资料后，系统将校验并预占所选流水的可开票金额。
              </p>
            </div>

            <div className="grid gap-5 p-5 sm:grid-cols-2 sm:p-6">
              <FormField id="title" label="票据抬头">
                <div className="relative">
                  <Building2 className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <Input
                    id="title"
                    name="title"
                    required
                    maxLength={200}
                    defaultValue={confirmation.title || ""}
                    placeholder="请输入单位或个人名称"
                    className={`${fieldClassName} pl-9`}
                  />
                </div>
              </FormField>
              <FormField id="taxNo" label="统一社会信用代码">
                <Input
                  id="taxNo"
                  name="taxNo"
                  required
                  minLength={18}
                  maxLength={18}
                  pattern="[0-9A-Za-z]{18}"
                  defaultValue={confirmation.taxNo || ""}
                  placeholder="请输入18位统一社会信用代码"
                  className={`${fieldClassName} uppercase`}
                />
              </FormField>
              <FormField id="amount" label="申请开票金额" required={false}>
                <div className="relative">
                  <BadgeDollarSign className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <Input
                    id="amount"
                    name="amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    defaultValue={confirmation.amountMode === "specified" ? confirmation.requestedAmount : undefined}
                    placeholder="选填，不填则按到账剩余可开票金额全额开票"
                    className={`${fieldClassName} pl-9`}
                  />
                </div>
                <p className="text-xs leading-5 text-slate-400">
                  不填写时，系统将按所选流水当前剩余可开票金额全额预占。
                </p>
              </FormField>
              <FormField id="applicantName" label="申请人姓名">
                <Input
                  id="applicantName"
                  name="applicantName"
                  required
                  readOnly
                  aria-readonly="true"
                  value={confirmation.applicantName}
                  className="h-10 cursor-not-allowed border-slate-200 bg-slate-50 text-slate-500 focus-visible:border-slate-200 focus-visible:ring-0"
                />
              </FormField>
              <FormField id="applicantPhone" label="申请人手机号">
                <Input
                  id="applicantPhone"
                  name="applicantPhone"
                  type="tel"
                  required
                  inputMode="numeric"
                  pattern="1[3-9][0-9]{9}"
                  maxLength={11}
                  defaultValue={confirmation.applicantPhone || ""}
                  placeholder="请输入11位手机号"
                  className={fieldClassName}
                />
              </FormField>
              <FormField id="applicantEmail" label="申请人邮箱" required={false}>
                <Input
                  id="applicantEmail"
                  name="applicantEmail"
                  type="email"
                  maxLength={255}
                  defaultValue={confirmation.applicantEmail || ""}
                  placeholder="name@example.com"
                  className={fieldClassName}
                />
              </FormField>
              <div className="sm:col-span-2">
                <FormField id="mailingAddress" label="邮寄地址" required={false}>
                  <div className="relative">
                    <MapPin className="pointer-events-none absolute left-3 top-3 size-4 text-slate-400" aria-hidden="true" />
                    <textarea
                      id="mailingAddress"
                      name="mailingAddress"
                      rows={3}
                      maxLength={500}
                      defaultValue={confirmation.mailingAddress || ""}
                      placeholder="请输入省、市、区及详细街道门牌信息"
                      className="w-full resize-y rounded-md border border-sky-100 bg-white py-2.5 pl-9 pr-3 text-sm leading-6 text-slate-700 shadow-xs outline-none transition-[color,box-shadow] placeholder:text-slate-400 focus:border-sky-400 focus:ring-4 focus:ring-sky-100"
                    />
                  </div>
                </FormField>
              </div>
              <div className="sm:col-span-2">
                <FormField id="remarks" label="备注" required={false}>
                  <div className="relative">
                    <MessageSquareText className="pointer-events-none absolute left-3 top-3 size-4 text-slate-400" aria-hidden="true" />
                    <textarea
                      id="remarks"
                      name="remarks"
                      rows={3}
                      maxLength={1000}
                      defaultValue={confirmation.remarks || ""}
                      placeholder="请输入需要补充说明的信息"
                      className="w-full resize-y rounded-md border border-sky-100 bg-white py-2.5 pl-9 pr-3 text-sm leading-6 text-slate-700 shadow-xs outline-none transition-[color,box-shadow] placeholder:text-slate-400 focus:border-sky-400 focus:ring-4 focus:ring-sky-100"
                    />
                  </div>
                </FormField>
              </div>
            </div>
          </section>
        ) : null}

        <div className="sticky bottom-4 z-10 mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-sky-100 bg-white/95 px-5 py-4 shadow-[0_12px_36px_rgba(48,93,125,0.14)] backdrop-blur sm:px-6">
          <p className="text-xs text-slate-400">
            {confirmation.amountMode === "unspecified"
              ? "选择流水并补录票据信息后，将预占金额并进入待审核状态。"
              : confirmation.amountMode === "full_available"
                ? "选中流水后将按当前剩余可开票金额全额预占，并进入待审核状态。"
                : "选中流水后将预占本次申请金额，并进入待审核状态。"}
          </p>
          <div className="ml-auto flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={confirmMutation.isPending || cancelMutation.isPending}
            className="h-10 min-w-24 border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            onClick={() => {
              setCancelErrorMessage("");
              setShowCancelConfirmation(true);
            }}
          >
            <X className="size-4" aria-hidden="true" />
            取消申请
          </Button>
          <Button
            type="submit"
            disabled={!selectedBankFlowId || confirmMutation.isPending || cancelMutation.isPending}
            className="h-10 min-w-32 bg-sky-600 text-white shadow-sm hover:bg-sky-700"
          >
            <CheckCircle2 className="size-4" aria-hidden="true" />
            {confirmMutation.isPending ? "确认中..." : "确认所选流水"}
          </Button>
          </div>
        </div>
      </form>

      {showCancelConfirmation ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-[1px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !cancelMutation.isPending) {
              setShowCancelConfirmation(false);
              setCancelErrorMessage("");
            }
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="cancel-invoice-request-title"
            aria-describedby="cancel-invoice-request-description"
            className="w-full max-w-md rounded-2xl border border-rose-100 bg-white p-6 shadow-[0_24px_70px_rgba(15,23,42,0.22)]"
          >
            <div className="flex items-start gap-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-600 ring-1 ring-inset ring-rose-200">
                <X className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2
                  id="cancel-invoice-request-title"
                  className="text-base font-semibold text-slate-900"
                >
                  取消票据申请
                </h2>
                <p
                  id="cancel-invoice-request-description"
                  className="mt-2 text-sm leading-6 text-slate-600"
                >
                  取消后该申请仍会保留在开票记录中，并标记为“已取消”。
                </p>
              </div>
            </div>
            {cancelErrorMessage ? (
              <p className="mt-4 rounded-lg border border-rose-100 bg-rose-50 px-3 py-2.5 text-sm text-rose-700">
                {cancelErrorMessage}
              </p>
            ) : null}
            <div className="mt-6 flex justify-end gap-3">
              <Button
                type="button"
                variant="outline"
                autoFocus
                disabled={cancelMutation.isPending}
                onClick={() => {
                  setShowCancelConfirmation(false);
                  setCancelErrorMessage("");
                }}
                className="h-10 min-w-24 border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              >
                暂不取消
              </Button>
              <Button
                type="button"
                disabled={cancelMutation.isPending}
                onClick={() => cancelMutation.mutate({ requestId })}
                className="h-10 min-w-24 bg-rose-600 text-white hover:bg-rose-700"
              >
                <X className="size-4" aria-hidden="true" />
                {cancelMutation.isPending ? "取消中..." : "确认取消"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {confirmErrorMessage ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-[1px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setConfirmErrorMessage(null);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="flow-confirmation-error-title"
            aria-describedby="flow-confirmation-error-description"
            className="w-full max-w-md rounded-2xl border border-amber-100 bg-white p-6 shadow-[0_24px_70px_rgba(15,23,42,0.22)]"
          >
            <div className="flex items-start gap-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600 ring-1 ring-inset ring-amber-200">
                <AlertTriangle className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2
                  id="flow-confirmation-error-title"
                  className="text-base font-semibold text-slate-900"
                >
                  无法选择该流水
                </h2>
                <p
                  id="flow-confirmation-error-description"
                  className="mt-2 text-sm leading-6 text-slate-600"
                >
                  {confirmErrorMessage}
                </p>
              </div>
            </div>
            <div className="mt-6 flex justify-end">
              <Button
                type="button"
                autoFocus
                onClick={() => setConfirmErrorMessage(null)}
                className="h-10 min-w-24 bg-sky-600 text-white hover:bg-sky-700"
              >
                我知道了
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
