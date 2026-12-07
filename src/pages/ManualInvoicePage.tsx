import { LIST_PAGE_SIZE } from "../lib/listPagination";
import {
  ArrowLeft,
  BadgeDollarSign,
  Building2,
  CalendarClock,
  CircleCheckBig,
  ImagePlus,
  Landmark,
  MapPin,
  MessageSquareText,
  ReceiptText,
  Search,
  Send,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { ArrivalDatePicker } from "../components/ArrivalDatePicker";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { useAuth } from "../hooks/useAuth";
import { createClientUuid } from "../lib/clientUuid";
import { trpc } from "../providers/trpc";

type InvoiceMethod = "bank_flow" | "order";
type BankFlowLookupMode = "exact" | "fuzzy";
type BankFlowLookupMethod = "account_name" | "reference_no";

const fieldClassName = "invoice-flow-confirmation-field-class-name";
const paymentVoucherAccept = "image/jpeg,image/png,image/webp";
const paymentVoucherMaxInputBytes = 10 * 1024 * 1024;

async function uploadPaymentVoucher(requestId: number, file: File) {
  const formData = new FormData();
  formData.set("file", file);
  const response = await fetch(`/api/invoices/${requestId}/payment-voucher`, {
    method: "POST",
    credentials: "include",
    headers: { "X-Requested-With": "XMLHttpRequest" },
    body: formData,
  });
  const payload = await response.json().catch(() => null) as { error?: string } | null;
  if (!response.ok) throw new Error(payload?.error || "支付凭证上传失败");
  return payload;
}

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
        {required ? (
          <RequiredMark />
        ) : (
          <span className="invoice-flow-confirmation-label">选填</span>
        )}
      </Label>
      {children}
    </div>
  );
}

export default function ManualInvoicePage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const [method, setMethod] = useState<InvoiceMethod>("bank_flow");
  const [bankFlowLookupMode, setBankFlowLookupMode] = useState<BankFlowLookupMode>("exact");
  const [bankFlowLookupMethod, setBankFlowLookupMethod] = useState<BankFlowLookupMethod>("account_name");
  const [submitError, setSubmitError] = useState("");
  const [queuedRequestId, setQueuedRequestId] = useState<number | null>(null);
  const [queuedMethod, setQueuedMethod] = useState<InvoiceMethod | null>(null);
  const [queuedLookupMode, setQueuedLookupMode] = useState<BankFlowLookupMode | null>(null);
  const [paymentVoucher, setPaymentVoucher] = useState<File | null>(null);
  const [paymentVoucherSaved, setPaymentVoucherSaved] = useState(false);
  const [isUploadingPaymentVoucher, setIsUploadingPaymentVoucher] = useState(false);
  const paymentVoucherInputRef = useRef<HTMLInputElement>(null);
  const [paymentVoucherPreviewUrl, setPaymentVoucherPreviewUrl] = useState("");
  const [idempotencyKey] = useState(createClientUuid);
  const createInvoice = trpc.invoice.create.useMutation();
  const createOrderInvoice = trpc.invoice.createOrder.useMutation();
  const applicantName = user?.name || user?.username || "";

  useEffect(() => {
    if (!paymentVoucher) {
      setPaymentVoucherPreviewUrl("");
      return;
    }
    const previewUrl = URL.createObjectURL(paymentVoucher);
    setPaymentVoucherPreviewUrl(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [paymentVoucher]);

  function clearPaymentVoucher() {
    setPaymentVoucher(null);
    if (paymentVoucherInputRef.current) paymentVoucherInputRef.current.value = "";
  }

  function handlePaymentVoucherChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setSubmitError("支付凭证仅支持JPG、PNG或WebP图片");
      event.currentTarget.value = "";
      return;
    }
    if (file.size > paymentVoucherMaxInputBytes) {
      setSubmitError("支付凭证原图不能超过10MB");
      event.currentTarget.value = "";
      return;
    }
    setSubmitError("");
    setPaymentVoucher(file);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError("");
    const formData = new FormData(event.currentTarget);
    const selectedPaymentVoucher = paymentVoucher;
    const isFuzzyLookup = method === "bank_flow" && bankFlowLookupMode === "fuzzy";
    const needsArrivalDate = method === "bank_flow" && !isFuzzyLookup && bankFlowLookupMethod === "account_name";
    const arrivalDate = needsArrivalDate ? String(formData.get("arrivalDate") || "") : undefined;
    if (needsArrivalDate && !arrivalDate) {
      setSubmitError("请选择到账日期");
      event.currentTarget.querySelector<HTMLButtonElement>("#arrivalDate")?.focus();
      return;
    }
    const amountInput = String(formData.get("amount") || "").trim();
    const orderNos = method === "order"
      ? Array.from(new Set(
        String(formData.get("orderNos") || "")
          .split(/\r?\n/)
          .map((value) => value.trim())
          .filter(Boolean),
      ))
      : [];
    const orderNosInput = event.currentTarget.elements.namedItem("orderNos") as HTMLTextAreaElement | null;
    if (orderNosInput) {
      const invalidMessage = orderNos.length === 0
        ? "请至少输入一个订单号"
        : orderNos.some((orderNo) => orderNo.length > 100)
          ? "每个订单号最多输入100个字符"
          : "";
      orderNosInput.setCustomValidity(invalidMessage);
      if (invalidMessage) {
        orderNosInput.reportValidity();
        return;
      }
    }
    if (method === "bank_flow") {
      try {
        const created = await createInvoice.mutateAsync({
          idempotencyKey,
          lookupMode: bankFlowLookupMode,
          lookupMethod: isFuzzyLookup
            ? "account_name_month_keyword"
            : bankFlowLookupMethod === "account_name"
              ? "account_name_date"
              : "bank_reference",
          arrivalDate,
          arrivalMonth: isFuzzyLookup
            ? String(formData.get("arrivalMonth") || "")
            : undefined,
          accountName: isFuzzyLookup || bankFlowLookupMethod === "account_name"
            ? String(formData.get("accountName") || "")
            : undefined,
          bankName: !isFuzzyLookup && bankFlowLookupMethod === "reference_no"
            ? String(formData.get("bank") || "")
            : undefined,
          referenceNo: !isFuzzyLookup && bankFlowLookupMethod === "reference_no"
            ? String(formData.get("referenceNo") || "")
            : undefined,
          amountMode: isFuzzyLookup ? undefined : amountInput ? "specified" : "full_available",
          requestedAmount: !isFuzzyLookup && amountInput ? Number(amountInput) : undefined,
          title: isFuzzyLookup ? undefined : String(formData.get("title") || ""),
          taxNo: isFuzzyLookup ? undefined : String(formData.get("taxNo") || ""),
          applicantPhone: isFuzzyLookup ? undefined : String(formData.get("applicantPhone") || ""),
          applicantEmail: isFuzzyLookup ? undefined : String(formData.get("applicantEmail") || ""),
          mailingAddress: isFuzzyLookup ? undefined : String(formData.get("mailingAddress") || ""),
          remarks: isFuzzyLookup ? undefined : String(formData.get("remarks") || ""),
        });
        if (selectedPaymentVoucher) {
          setIsUploadingPaymentVoucher(true);
          try {
            await uploadPaymentVoucher(created.id, selectedPaymentVoucher);
          } catch (error) {
            setSubmitError(
              `开票申请已创建，但${error instanceof Error ? error.message : "支付凭证上传失败"}。请保留已选图片并再次提交，系统不会重复创建申请。`,
            );
            return;
          } finally {
            setIsUploadingPaymentVoucher(false);
          }
        }
        if (!selectedPaymentVoucher && created.status !== "queued") {
          setSubmitError("申请已创建，但当前状态不是“排队中”，请返回开票记录核对。");
          return;
        }
        utils.invoice.list.setData({ page: 1 }, (previous) => previous && ({
          total: previous.total + (previous.items.some((record) => record.id === created.id) ? 0 : 1),
          items: [{ ...created, source: "manual" as const, orderNos: [] }, ...previous.items.filter((record) => record.id !== created.id)].slice(0, LIST_PAGE_SIZE),
        }));
        void utils.invoice.list.invalidate();
        setQueuedRequestId(created.id);
        setQueuedMethod("bank_flow");
        setQueuedLookupMode(bankFlowLookupMode);
        setPaymentVoucherSaved(Boolean(selectedPaymentVoucher));
      } catch (error) {
        setSubmitError(error instanceof Error ? error.message : "提交开票申请失败");
      }
      return;
    }

    try {
      const created = await createOrderInvoice.mutateAsync({
        idempotencyKey,
        orderNos,
        title: String(formData.get("title") || ""),
        taxNo: String(formData.get("taxNo") || ""),
        applicantPhone: String(formData.get("applicantPhone") || ""),
        applicantEmail: String(formData.get("applicantEmail") || ""),
        mailingAddress: String(formData.get("mailingAddress") || ""),
        remarks: String(formData.get("remarks") || ""),
      });
      if (!created) {
        setSubmitError("提交订单开票申请失败");
        return;
      }
      if (selectedPaymentVoucher) {
        setIsUploadingPaymentVoucher(true);
        try {
          await uploadPaymentVoucher(created.id, selectedPaymentVoucher);
        } catch (error) {
          setSubmitError(
            `订单开票申请已创建，但${error instanceof Error ? error.message : "支付凭证上传失败"}。请保留已选图片并再次提交，系统不会重复创建申请。`,
          );
          return;
        } finally {
          setIsUploadingPaymentVoucher(false);
        }
      }
      if (!selectedPaymentVoucher && created.status !== "queued") {
        setSubmitError("订单开票申请已创建，但当前状态不是“排队中”，请返回开票记录核对。");
        return;
      }
      utils.invoice.list.setData({ page: 1 }, (previous) => previous && ({
        total: previous.total + (previous.items.some((record) => record.id === created.id) ? 0 : 1),
        items: [{ ...created, source: "manual" as const, lookupMethod: "account_name_date" as const, orderNos }, ...previous.items.filter((record) => record.id !== created.id)].slice(0, LIST_PAGE_SIZE),
      }));
      void utils.invoice.list.invalidate();
      setQueuedRequestId(created.id);
      setQueuedMethod("order");
      setQueuedLookupMode(null);
      setPaymentVoucherSaved(Boolean(selectedPaymentVoucher));
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "提交订单开票申请失败");
    }
  }

  return (
    <section className="ui-mx-auto-max-w--1280px" aria-labelledby="manual-invoice-title">
      <div className="page-heading page-heading-spaced">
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
        <h1 id="manual-invoice-title" className="page-title">人工开票</h1>
        <p className="page-heading-description">填写申请信息后提交至开票队列。</p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="invoice-applicant-information-section"
      >
        <div className="manual-invoice-container">
          <fieldset>
            <legend className="manual-invoice-legend">
              开票方式 <RequiredMark />
            </legend>
            <div className="manual-invoice-grid">
              <button
                type="button"
                className={`manual-invoice-button ${
                  method === "bank_flow"
                    ? "manual-invoice-button-border-sky-400"
                    : "manual-invoice-button-border-slate-200"
                }`}
                onClick={() => setMethod("bank_flow")}
                aria-pressed={method === "bank_flow"}
              >
                <span className={`manual-invoice-row-flex ${method === "bank_flow" ? "ui-bg-sky-600-text-white" : "ui-bg-slate-100-text-slate-500"}`}>
                  <Landmark className="icon-medium" aria-hidden="true" />
                </span>
                <span>
                  <span className="manual-invoice-label">流水开票</span>
                  <span className="manual-invoice-label-mt-1">通过到账户名或流水号申请开票</span>
                </span>
              </button>
              <button
                type="button"
                className={`manual-invoice-button ${
                  method === "order"
                    ? "manual-invoice-button-border-sky-400"
                    : "manual-invoice-button-border-slate-200"
                }`}
                onClick={() => setMethod("order")}
                aria-pressed={method === "order"}
              >
                <span className={`manual-invoice-row-flex ${method === "order" ? "ui-bg-sky-600-text-white" : "ui-bg-slate-100-text-slate-500"}`}>
                  <ReceiptText className="icon-medium" aria-hidden="true" />
                </span>
                <span>
                  <span className="manual-invoice-label">订单开票</span>
                  <span className="manual-invoice-label-mt-1">按订单号查找对应订单明细</span>
                </span>
              </button>
            </div>
          </fieldset>

          <div className="manual-invoice-grid-grid">
            {method === "bank_flow" ? (
              <>
                <fieldset className="ui-sm-col-span-2">
                  <legend className="manual-invoice-legend">
                    查找模式 <RequiredMark />
                  </legend>
                  <div className="manual-invoice-grid">
                    <button
                      type="button"
                      className={`manual-invoice-button-flex ${
                        bankFlowLookupMode === "exact"
                          ? "manual-invoice-button-border-sky-400-bg-sky-50"
                          : "manual-invoice-button-border-slate-200-bg-white"
                      }`}
                      onClick={() => setBankFlowLookupMode("exact")}
                      aria-pressed={bankFlowLookupMode === "exact"}
                    >
                      <Search className="icon-small" aria-hidden="true" />
                      精确查找
                    </button>
                    <button
                      type="button"
                      className={`manual-invoice-button-flex ${
                        bankFlowLookupMode === "fuzzy"
                          ? "manual-invoice-button-border-sky-400-bg-sky-50"
                          : "manual-invoice-button-border-slate-200-bg-white"
                      }`}
                      onClick={() => setBankFlowLookupMode("fuzzy")}
                      aria-pressed={bankFlowLookupMode === "fuzzy"}
                    >
                      <Search className="icon-small" aria-hidden="true" />
                      模糊查找
                    </button>
                  </div>
                </fieldset>

                {bankFlowLookupMode === "exact" ? (
                  <>
                    <fieldset className="ui-sm-col-span-2">
                      <legend className="manual-invoice-legend">
                        到账记录查找方式 <RequiredMark />
                      </legend>
                      <div className="manual-invoice-grid">
                        <button
                          type="button"
                          className={`manual-invoice-button-flex ${
                            bankFlowLookupMethod === "account_name"
                              ? "manual-invoice-button-border-sky-400-bg-sky-50"
                              : "manual-invoice-button-border-slate-200-bg-white"
                          }`}
                          onClick={() => setBankFlowLookupMethod("account_name")}
                          aria-pressed={bankFlowLookupMethod === "account_name"}
                        >
                          <Search className="icon-small" aria-hidden="true" />
                          通过到账户名查找
                        </button>
                        <button
                          type="button"
                          className={`manual-invoice-button-flex ${
                            bankFlowLookupMethod === "reference_no"
                              ? "manual-invoice-button-border-sky-400-bg-sky-50"
                              : "manual-invoice-button-border-slate-200-bg-white"
                          }`}
                          onClick={() => setBankFlowLookupMethod("reference_no")}
                          aria-pressed={bankFlowLookupMethod === "reference_no"}
                        >
                          <Search className="icon-small" aria-hidden="true" />
                          通过流水号查找
                        </button>
                      </div>
                    </fieldset>

                    {bankFlowLookupMethod === "account_name" ? (
                      <>
                        <FormField id="arrivalDate" label="到账日期">
                          <ArrivalDatePicker className={fieldClassName} />
                        </FormField>
                        <FormField id="accountName" label="到账户名">
                          <Input id="accountName" name="accountName" required maxLength={200} placeholder="请输入银行流水中的对方户名" className={fieldClassName} />
                        </FormField>
                      </>
                    ) : (
                      <>
                        <FormField id="bank" label="银行">
                          <select
                            id="bank"
                            name="bank"
                            required
                            defaultValue=""
                            className={`${fieldClassName} manual-invoice-select`}
                          >
                            <option value="" disabled>请选择银行</option>
                            <option>工商银行</option>
                            <option>广发银行</option>
                            <option>中国银行</option>
                          </select>
                        </FormField>
                        <FormField id="referenceNo" label="流水号">
                          <Input id="referenceNo" name="referenceNo" required maxLength={100} placeholder="请输入银行流水号" className={fieldClassName} />
                        </FormField>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <FormField id="arrivalMonth" label="到账月份">
                      <div className="ui-relative">
                        <CalendarClock className="invoice-flow-confirmation-building2" aria-hidden="true" />
                        <Input
                          id="arrivalMonth"
                          name="arrivalMonth"
                          type="month"
                          required
                          aria-describedby="arrival-month-help"
                          className={`${fieldClassName} ui-pl-9`}
                        />
                      </div>
                      <p id="arrival-month-help" className="help-text">
                        若月份选择器无法打开，请按 YYYY-MM 格式手动填写，例如 2026-08。
                      </p>
                    </FormField>
                    <FormField id="accountName" label="到账户名关键字">
                      <Input id="accountName" name="accountName" required maxLength={200} placeholder="请输入到账户名关键字" className={fieldClassName} />
                    </FormField>
                  </>
                )}
              </>
            ) : (
              <div className="ui-sm-col-span-2">
                <FormField id="orderNos" label="订单号">
                  <textarea
                    id="orderNos"
                    name="orderNos"
                    required
                    rows={5}
                    maxLength={5000}
                    placeholder={"请输入订单号，每行一个\n例如：\nWX202607220001\nWX202607220002"}
                    aria-describedby="order-nos-help"
                    onInput={(event) => event.currentTarget.setCustomValidity("")}
                    className="manual-invoice-textarea"
                  />
                  <p id="order-nos-help" className="help-text">
                    每行填写一个订单号，空行和重复订单号会在提交时自动忽略。
                  </p>
                </FormField>
              </div>
            )}
          </div>

          {method !== "bank_flow" || bankFlowLookupMode === "exact" ? (
            <div className="manual-invoice-grid-grid">
            <FormField id="title" label="票据抬头">
              <div className="ui-relative">
                <Building2 className="invoice-flow-confirmation-building2" aria-hidden="true" />
                <Input id="title" name="title" required maxLength={200} placeholder="请输入单位或个人名称" className={`${fieldClassName} ui-pl-9`} />
              </div>
            </FormField>
            <FormField id="taxNo" label="统一社会信用代码（个人请填写身份证号）">
              <Input id="taxNo" name="taxNo" required minLength={18} maxLength={18} pattern="[0-9A-Za-z]{18}" placeholder="请输入18位统一社会信用代码" className={`${fieldClassName} ui-uppercase`} />
            </FormField>
            <FormField id="amount" label="申请开票金额" required={false}>
              <div className="ui-relative">
                <BadgeDollarSign className="invoice-flow-confirmation-building2" aria-hidden="true" />
                <Input
                  id="amount"
                  name="amount"
                  type="number"
                  required={false}
                  disabled={method === "order"}
                  min="0.01"
                  step="0.01"
                  inputMode="decimal"
                  placeholder={method === "order"
                    ? "无需手工填写"
                    : "选填，不填则按到账剩余可开票金额全额开票"}
                  className={`${fieldClassName} manual-invoice-input`}
                />
              </div>
              <p className="help-text">
                {method === "order"
                  ? "无需手工填写，系统将按已认账且未开票的唯一订单明细自动汇总。"
                  : "不填写时，系统将在匹配或确认流水时按该流水当前剩余可开票金额全额预占。"}
              </p>
            </FormField>
            <FormField id="applicantName" label="申请人姓名">
              <Input
                id="applicantName"
                name="applicantName"
                required
                readOnly
                aria-readonly="true"
                value={applicantName}
                className="invoice-flow-confirmation-input"
              />
            </FormField>
            <FormField id="applicantPhone" label="申请人手机号">
              <Input id="applicantPhone" name="applicantPhone" type="tel" required inputMode="numeric" pattern="1[3-9][0-9]{9}" maxLength={11} placeholder="请输入11位手机号" className={fieldClassName} />
            </FormField>
            <FormField id="applicantEmail" label="申请人邮箱" required={false}>
              <Input id="applicantEmail" name="applicantEmail" type="email" maxLength={255} placeholder="name@example.com" className={fieldClassName} />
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
                    placeholder="请输入需要补充说明的信息"
                    className="invoice-flow-confirmation-textarea"
                  />
                </div>
              </FormField>
            </div>
            </div>
          ) : null}

          <div className="manual-invoice-grid-grid">
            <div className="ui-sm-col-span-2">
              <FormField id="paymentVoucher" label="支付凭证" required={false}>
                <input
                  ref={paymentVoucherInputRef}
                  id="paymentVoucher"
                  type="file"
                  accept={paymentVoucherAccept}
                  className="ui-sr-only"
                  onChange={handlePaymentVoucherChange}
                />
                {paymentVoucher && paymentVoucherPreviewUrl ? (
                  <div className="manual-invoice-row-flex-flex-col">
                    <img
                      src={paymentVoucherPreviewUrl}
                      alt="支付凭证预览"
                      className="manual-invoice-img"
                    />
                    <div className="ui-min-w-0-flex-1">
                      <p className="manual-invoice-p">{paymentVoucher.name}</p>
                      <p className="help-text ui-mt-1">
                        {(paymentVoucher.size / 1024 / 1024).toFixed(2)} MB · 保存时自动压缩
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      className="manual-invoice-button-h-9"
                      onClick={clearPaymentVoucher}
                    >
                      <X className="icon-small" aria-hidden="true" />
                      移除
                    </Button>
                  </div>
                ) : (
                  <label
                    htmlFor="paymentVoucher"
                    className="manual-invoice-label-flex"
                  >
                    <ImagePlus className="icon-medium" aria-hidden="true" />
                    选择支付凭证图片
                  </label>
                )}
                <p className="help-text">
                  支持JPG、PNG、WebP，原图不超过10MB；保存时最长边压缩至1200px以内，单张不超过600KB。
                </p>
              </FormField>
            </div>
          </div>
        </div>

        {submitError ? (
          <div className="manual-invoice-container-border-t">
            {submitError}
          </div>
        ) : null}

        <div className="manual-invoice-row-flex-items-center">
          <Button type="button" variant="outline" className="invoice-order-confirmation-button" onClick={() => navigate("/invoices")}>
            取消
          </Button>
          <Button
            type="submit"
            disabled={createInvoice.isPending || createOrderInvoice.isPending || isUploadingPaymentVoucher || queuedRequestId !== null}
            className="invoice-flow-confirmation-button-h-10-min-w-24-bg-sky-600"
          >
            <Send className="icon-small" aria-hidden="true" />
            {isUploadingPaymentVoucher
              ? "上传凭证中..."
              : createInvoice.isPending || createOrderInvoice.isPending
                ? "提交中..."
                : "提交"}
          </Button>
        </div>
      </form>

      {queuedRequestId !== null ? (
        <div
          className="invoice-flow-confirmation-row-fixed"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="invoice-submit-success-title"
        >
          <div className="manual-invoice-container-w-full">
            <span className="manual-invoice-badge">
              <CircleCheckBig className="ui-size-6" aria-hidden="true" />
            </span>
            <h2 id="invoice-submit-success-title" className="section-title ui-mt-4">
              {queuedMethod === "order"
                ? "订单查找中"
                : queuedLookupMode === "fuzzy"
                  ? "流水查找中"
                  : "提交成功"}
            </h2>
            <p className="manual-invoice-p-mt-2">
              {paymentVoucherSaved
                ? "申请和支付凭证已保存，请稍后在开票记录中查看结果"
                : "申请已进入查找队列，请稍后在开票记录中查看结果"}
            </p>
            <Button
              type="button"
              autoFocus
              className="manual-invoice-button-mt-6"
              onClick={() => {
                setQueuedRequestId(null);
                setQueuedMethod(null);
                setQueuedLookupMode(null);
                setPaymentVoucherSaved(false);
                navigate("/invoices", { replace: true });
              }}
            >
              确定
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
