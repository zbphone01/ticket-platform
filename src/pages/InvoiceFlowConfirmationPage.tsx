import { InvoiceConfirmationActions } from "../components/InvoiceConfirmationActions";
import {
  AlertTriangle,
  ArrowLeft,
  BadgeDollarSign,
  Building2,
  CalendarClock,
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

const fieldClassName = "invoice-flow-confirmation-field-class-name";

function RequiredMark() {
  return <span className="ui-text-rose-500" aria-hidden="true">*</span>;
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
    <div className="ui-space-y-2">
      <Label htmlFor={id} className="ui-text-slate-700">
        {label}
        {required ? <RequiredMark /> : <span className="invoice-flow-confirmation-label">选填</span>}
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
    return <div className="feedback-loading">正在加载候选银行流水...</div>;
  }
  if (detailQuery.error || !confirmation) {
    return (
      <div className="feedback-error">
        候选流水加载失败：{detailQuery.error?.message || "开票申请不存在"}
      </div>
    );
  }

  return (
    <section className="ui-mx-auto-max-w--1280px" aria-labelledby="flow-confirmation-title">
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
            <h1
              id="flow-confirmation-title"
              className="page-title"
            >
              银行流水确认
            </h1>
            <span className="invoice-flow-confirmation-badge">
              <ShieldQuestion className="ui-size-3-5" aria-hidden="true" />
              待确认
            </span>
          </div>
          <p className="page-heading-description">
            {confirmation.lookupMode === "fuzzy"
              ? "流水查找已完成，请核对候选记录并补录票据申请信息。"
              : "当前申请匹配到多条可用银行流水，请人工核对并选择对应记录。"}
          </p>
        </div>
        <div className="invoice-flow-confirmation-container-rounded-lg">
          确认单号：
          <span className="invoice-flow-confirmation-label-ml-1">
            {confirmation.requestNo}
          </span>
        </div>
      </div>

      <section
        className="invoice-applicant-information-section"
        aria-labelledby="application-information-heading"
      >
        <div className="invoice-applicant-information-container">
          <h2
            id="application-information-heading"
            className="section-title invoice-applicant-information-h2"
          >
            <ReceiptText className="ui-size-4-text-sky-600" aria-hidden="true" />
            流水开票申请信息
          </h2>
          <p className="invoice-applicant-information-p">
            核对申请提交内容与本次银行流水查找条件。
          </p>
        </div>

        <div className="invoice-flow-confirmation-grid">
          <div className="invoice-request-match-result-container">
            <div className="invoice-request-match-result-row">
              <span className="invoice-request-match-result-row-flex">
                <UserRound className="icon-small" aria-hidden="true" />
              </span>
              <h3 className="invoice-request-match-result-h3">申请提交信息</h3>
            </div>
            <dl className="invoice-request-match-result-dl">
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
                  <dt className="ui-text-xs-text-slate-400">{label}</dt>
                  <dd className={`invoice-flow-confirmation-dd ${label.includes("金额") ? "invoice-request-match-result-dd-font-semibold" : ""}`}>
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="invoice-flow-confirmation-container-rounded-xl-border">
            <div className="invoice-flow-confirmation-row-mb-4">
              <div className="invoice-applicant-information-h2">
                <span className="invoice-flow-confirmation-row-flex-size-8">
                  <Search className="icon-small" aria-hidden="true" />
                </span>
                <h3 className="invoice-request-match-result-h3">本次查找条件</h3>
              </div>
              <span className="invoice-flow-confirmation-badge-rounded-full">
                {confirmation.lookupMode === "fuzzy"
                  ? "模糊查找"
                  : confirmation.lookupMethod === "account_name_date"
                    ? "通过到账户名查找"
                    : "通过流水号查找"}
              </span>
            </div>
            <dl className="ui-space-y-4">
              {confirmation.lookupMode === "fuzzy" ? (
                <>
                  <div>
                    <dt className="ui-text-xs-text-slate-400">到账月份</dt>
                    <dd className="invoice-flow-confirmation-dd-mt-1">{displayValue(confirmation.arrivalMonth)}</dd>
                  </div>
                  <div>
                    <dt className="ui-text-xs-text-slate-400">到账户名关键字</dt>
                    <dd className="invoice-flow-confirmation-dd">{displayValue(confirmation.accountName)}</dd>
                  </div>
                </>
              ) : confirmation.lookupMethod === "account_name_date" ? (
                <>
                  <div>
                    <dt className="ui-text-xs-text-slate-400">到账日期</dt>
                    <dd className="invoice-flow-confirmation-dd-mt-1">{displayValue(confirmation.arrivalDate)}</dd>
                  </div>
                  <div>
                    <dt className="ui-text-xs-text-slate-400">到账户名</dt>
                    <dd className="invoice-flow-confirmation-dd">{displayValue(confirmation.accountName)}</dd>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <dt className="ui-text-xs-text-slate-400">银行</dt>
                    <dd className="invoice-flow-confirmation-dd">{displayValue(confirmation.bankName)}</dd>
                  </div>
                  <div>
                    <dt className="ui-text-xs-text-slate-400">流水号</dt>
                    <dd className="invoice-flow-confirmation-dd-mt-1">{displayValue(confirmation.referenceNo)}</dd>
                  </div>
                </>
              )}
            </dl>
            <div className="invoice-flow-confirmation-row-mt-5">
              <AlertTriangle className="invoice-flow-confirmation-alert-triangle" aria-hidden="true" />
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
          className="invoice-flow-confirmation-section"
          aria-labelledby="candidate-flow-heading"
        >
        <div className="invoice-flow-confirmation-row-flex-flex-wrap">
          <div>
            <h2
              id="candidate-flow-heading"
              className="section-title invoice-applicant-information-h2"
            >
              <Landmark className="ui-size-4-text-sky-600" aria-hidden="true" />
              候选银行流水
            </h2>
            <p className="invoice-applicant-information-p">
              待审、开票中和已开票金额已从可开票余额中扣除。
            </p>
          </div>
          <span className="invoice-flow-confirmation-badge-rounded-full-bg-white">
            匹配到 {candidates.length} 条结果
          </span>
        </div>

        <fieldset className="invoice-flow-confirmation-fieldset">
          <legend className="ui-sr-only">选择候选银行流水</legend>
          {candidates.map((candidate) => {
            const selectable = isSelectableCandidate(candidate, isFuzzyLookup);
            const waitingRecognition = candidate.exclusionCode === "FLOW_NOT_RECOGNIZED";
            const detailRecognition = candidate.exclusionCode === "FLOW_DETAIL_RECOGNITION";
            return (
              <label
                key={candidate.bankFlowId}
                htmlFor={`flow-${candidate.bankFlowId}`}
                className={`group invoice-flow-confirmation-label-block ${
                  selectable
                    ? "invoice-flow-confirmation-label-cursor-pointer"
                    : "invoice-flow-confirmation-label-cursor-not-allowed"
                }`}
              >
                <input
                  id={`flow-${candidate.bankFlowId}`}
                  name="flowCandidate"
                  type="radio"
                  disabled={!selectable}
                  checked={selectedBankFlowId === candidate.bankFlowId}
                  onChange={() => setSelectedBankFlowId(candidate.bankFlowId)}
                  className="peer ui-sr-only"
                />
                <div className="invoice-flow-confirmation-row-flex-items-start">
                  <span className="invoice-flow-confirmation-badge-mt-0-5">
                    <span className="invoice-flow-confirmation-badge-size-2" />
                  </span>
                  <div className="ui-min-w-0-flex-1">
                  <div className="invoice-flow-confirmation-row-flex-flex-wrap-items-start">
                    <div className="invoice-flow-confirmation-row-flex-min-w-0">
                      <span className="invoice-flow-confirmation-row-flex-size-8-shrink-0">
                        <Landmark className="icon-small" aria-hidden="true" />
                      </span>
                      <div className="ui-min-w-0">
                        <p className="invoice-request-match-result-h3">{candidate.bankName}</p>
                        <p className="help-text invoice-flow-confirmation-p-mt-0-5">
                          {candidate.referenceNo}
                        </p>
                      </div>
                    </div>
                    <span className={`invoice-flow-confirmation-badge-rounded-full-px-2-5 ${
                      candidate.isEligible
                        ? "invoice-flow-confirmation-label-bg-emerald-50"
                        : waitingRecognition
                          ? "status-pending-review"
                          : detailRecognition
                            ? "invoice-flow-confirmation-label-bg-rose-50"
                          : "invoice-flow-confirmation-label-bg-slate-100"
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

                  <dl className="invoice-flow-confirmation-dl">
                    <div>
                      <dt className="invoice-applicant-information-dt">
                        <CalendarClock className="ui-size-3-5" aria-hidden="true" />
                        到账时间
                      </dt>
                      <dd className="invoice-flow-confirmation-dd-mt-1">{candidate.transactionTime}</dd>
                    </div>
                    <div>
                      <dt className="invoice-applicant-information-dt">
                        <Link2 className="ui-size-3-5" aria-hidden="true" />
                        到账户名
                      </dt>
                      <dd className="invoice-flow-confirmation-dd">{candidate.counterpartyName || "-"}</dd>
                    </div>
                    {[
                      ["到账金额", candidate.flowAmount],
                      ["已待审金额", candidate.pendingAmount],
                      ["已开票金额", candidate.invoicedAmount],
                      ["可开票金额", candidate.availableAmount],
                    ].map(([label, amount]) => (
                      <div key={label}>
                        <dt className="invoice-applicant-information-dt">
                          <CircleDollarSign className="ui-size-3-5" aria-hidden="true" />
                          {label}
                        </dt>
                        <dd className={`invoice-flow-confirmation-dd-mt-1-text-sm ${label === "可开票金额" ? "ui-font-semibold-text-slate-900" : "ui-text-slate-700"}`}>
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
            className="invoice-flow-confirmation-section"
            aria-labelledby="ticket-application-information-heading"
          >
            <div className="invoice-applicant-information-container">
              <h2
                id="ticket-application-information-heading"
                className="section-title invoice-applicant-information-h2"
              >
                <ReceiptText className="ui-size-4-text-sky-600" aria-hidden="true" />
                票据申请信息
              </h2>
              <p className="invoice-applicant-information-p">
                补录开票资料后，系统将校验并预占所选流水的可开票金额。
              </p>
            </div>

            <div className="invoice-flow-confirmation-grid-grid">
              <FormField id="title" label="票据抬头">
                <div className="ui-relative">
                  <Building2 className="invoice-flow-confirmation-building2" aria-hidden="true" />
                  <Input
                    id="title"
                    name="title"
                    required
                    maxLength={200}
                    defaultValue={confirmation.title || ""}
                    placeholder="请输入单位或个人名称"
                    className={`${fieldClassName} ui-pl-9`}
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
                  className={`${fieldClassName} ui-uppercase`}
                />
              </FormField>
              <FormField id="amount" label="申请开票金额" required={false}>
                <div className="ui-relative">
                  <BadgeDollarSign className="invoice-flow-confirmation-building2" aria-hidden="true" />
                  <Input
                    id="amount"
                    name="amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    defaultValue={confirmation.amountMode === "specified" ? confirmation.requestedAmount : undefined}
                    placeholder="选填，不填则按到账剩余可开票金额全额开票"
                    className={`${fieldClassName} ui-pl-9`}
                  />
                </div>
                <p className="help-text">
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
                  className="invoice-flow-confirmation-input"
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
              <div className="ui-sm-col-span-2">
                <FormField id="mailingAddress" label="邮寄地址" required={false}>
                  <div className="ui-relative">
                    <MapPin className="invoice-flow-confirmation-map-pin" aria-hidden="true" />
                    <textarea
                      id="mailingAddress"
                      name="mailingAddress"
                      rows={3}
                      maxLength={500}
                      defaultValue={confirmation.mailingAddress || ""}
                      placeholder="请输入省、市、区及详细街道门牌信息"
                      className="invoice-flow-confirmation-textarea"
                    />
                  </div>
                </FormField>
              </div>
              <div className="ui-sm-col-span-2">
                <FormField id="remarks" label="备注" required={false}>
                  <div className="ui-relative">
                    <MessageSquareText className="invoice-flow-confirmation-map-pin" aria-hidden="true" />
                    <textarea
                      id="remarks"
                      name="remarks"
                      rows={3}
                      maxLength={1000}
                      defaultValue={confirmation.remarks || ""}
                      placeholder="请输入需要补充说明的信息"
                      className="invoice-flow-confirmation-textarea"
                    />
                  </div>
                </FormField>
              </div>
            </div>
          </section>
        ) : null}

        <InvoiceConfirmationActions
          description={confirmation.amountMode === "unspecified"
            ? "选择流水并补录票据信息后，将预占金额并进入待审核状态。"
            : confirmation.amountMode === "full_available"
              ? "选中流水后将按当前剩余可开票金额全额预占，并进入待审核状态。"
              : "选中流水后将预占本次申请金额，并进入待审核状态。"}
          confirmLabel="确认所选流水"
          confirming={confirmMutation.isPending}
          cancelling={cancelMutation.isPending}
          confirmDisabled={!selectedBankFlowId}
          onCancel={() => {
            setCancelErrorMessage("");
            setShowCancelConfirmation(true);
          }}
        />
      </form>

      {showCancelConfirmation ? (
        <div
          className="invoice-flow-confirmation-row-fixed"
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
            className="invoice-flow-confirmation-container-w-full"
          >
            <div className="invoice-flow-confirmation-row-flex-items-start">
              <span className="invoice-flow-confirmation-badge-flex">
                <X className="icon-medium" aria-hidden="true" />
              </span>
              <div className="ui-min-w-0">
                <h2
                  id="cancel-invoice-request-title"
                  className="section-title"
                >
                  取消票据申请
                </h2>
                <p
                  id="cancel-invoice-request-description"
                  className="invoice-flow-confirmation-p-mt-2"
                >
                  取消后该申请仍会保留在开票记录中，并标记为“已取消”。
                </p>
              </div>
            </div>
            {cancelErrorMessage ? (
              <p className="invoice-flow-confirmation-p-mt-4">
                {cancelErrorMessage}
              </p>
            ) : null}
            <div className="invoice-flow-confirmation-row-mt-6">
              <Button
                type="button"
                variant="outline"
                autoFocus
                disabled={cancelMutation.isPending}
                onClick={() => {
                  setShowCancelConfirmation(false);
                  setCancelErrorMessage("");
                }}
                className="invoice-flow-confirmation-button-h-10"
              >
                暂不取消
              </Button>
              <Button
                type="button"
                disabled={cancelMutation.isPending}
                onClick={() => cancelMutation.mutate({ requestId })}
                className="invoice-flow-confirmation-button-h-10-min-w-24"
              >
                <X className="icon-small" aria-hidden="true" />
                {cancelMutation.isPending ? "取消中..." : "确认取消"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {confirmErrorMessage ? (
        <div
          className="invoice-flow-confirmation-row-fixed"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setConfirmErrorMessage(null);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="flow-confirmation-error-title"
            aria-describedby="flow-confirmation-error-description"
            className="invoice-flow-confirmation-container-w-full-max-w-md"
          >
            <div className="invoice-flow-confirmation-row-flex-items-start">
              <span className="invoice-flow-confirmation-badge-flex-size-10">
                <AlertTriangle className="icon-medium" aria-hidden="true" />
              </span>
              <div className="ui-min-w-0">
                <h2
                  id="flow-confirmation-error-title"
                  className="section-title"
                >
                  无法选择该流水
                </h2>
                <p
                  id="flow-confirmation-error-description"
                  className="invoice-flow-confirmation-p-mt-2"
                >
                  {confirmErrorMessage}
                </p>
              </div>
            </div>
            <div className="invoice-flow-confirmation-row-mt-6-flex">
              <Button
                type="button"
                autoFocus
                onClick={() => setConfirmErrorMessage(null)}
                className="invoice-flow-confirmation-button-h-10-min-w-24-bg-sky-600"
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
