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
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { useAuth } from "../hooks/useAuth";
import { createClientUuid } from "../lib/clientUuid";
import { trpc } from "../providers/trpc";

type InvoiceMethod = "bank_flow" | "order";
type BankFlowLookupMode = "exact" | "fuzzy";
type BankFlowLookupMethod = "account_name" | "reference_no";

const fieldClassName = "h-10 border-sky-100 bg-white focus-visible:border-sky-400 focus-visible:ring-sky-100";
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
        {required ? (
          <RequiredMark />
        ) : (
          <span className="ml-1.5 text-xs font-normal text-slate-400">选填</span>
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
          arrivalDate: !isFuzzyLookup && bankFlowLookupMethod === "account_name"
            ? String(formData.get("arrivalDate") || "")
            : undefined,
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
        utils.invoice.list.setData(undefined, (records) => [
          { ...created, orderNos: [] },
          ...(records ?? []).filter((record) => record.id !== created.id),
        ].slice(0, 500));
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
      utils.invoice.list.setData(undefined, (records) => [
        { ...created, lookupMethod: "account_name_date" as const, orderNos },
        ...(records ?? []).filter((record) => record.id !== created.id),
      ].slice(0, 500));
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
    <section className="mx-auto max-w-5xl" aria-labelledby="manual-invoice-title">
      <div className="mb-5 flex items-center gap-3">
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
          <h1 id="manual-invoice-title" className="text-xl font-semibold tracking-tight text-slate-900">人工开票</h1>
          <p className="mt-1 text-sm text-slate-500">填写申请信息后提交至开票队列。</p>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_10px_30px_rgba(69,135,173,0.06)]"
      >
        <div className="space-y-8 p-5 sm:p-7">
          <fieldset>
            <legend className="mb-3 text-sm font-medium text-slate-700">
              开票方式 <RequiredMark />
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                className={`flex items-center gap-3 rounded-xl border p-4 text-left outline-none transition-all focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  method === "bank_flow"
                    ? "border-sky-400 bg-sky-50 ring-1 ring-sky-200"
                    : "border-slate-200 bg-white hover:border-sky-200 hover:bg-sky-50/40"
                }`}
                onClick={() => setMethod("bank_flow")}
                aria-pressed={method === "bank_flow"}
              >
                <span className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${method === "bank_flow" ? "bg-sky-600 text-white" : "bg-slate-100 text-slate-500"}`}>
                  <Landmark className="size-5" aria-hidden="true" />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-slate-800">流水开票</span>
                  <span className="mt-1 block text-xs text-slate-500">通过到账户名或流水号申请开票</span>
                </span>
              </button>
              <button
                type="button"
                className={`flex items-center gap-3 rounded-xl border p-4 text-left outline-none transition-all focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  method === "order"
                    ? "border-sky-400 bg-sky-50 ring-1 ring-sky-200"
                    : "border-slate-200 bg-white hover:border-sky-200 hover:bg-sky-50/40"
                }`}
                onClick={() => setMethod("order")}
                aria-pressed={method === "order"}
              >
                <span className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${method === "order" ? "bg-sky-600 text-white" : "bg-slate-100 text-slate-500"}`}>
                  <ReceiptText className="size-5" aria-hidden="true" />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-slate-800">订单开票</span>
                  <span className="mt-1 block text-xs text-slate-500">按订单号查找对应订单明细</span>
                </span>
              </button>
            </div>
          </fieldset>

          <div className="grid gap-5 border-t border-slate-100 pt-7 sm:grid-cols-2">
            {method === "bank_flow" ? (
              <>
                <fieldset className="sm:col-span-2">
                  <legend className="mb-3 text-sm font-medium text-slate-700">
                    查找模式 <RequiredMark />
                  </legend>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      className={`flex h-11 items-center justify-center gap-2 rounded-lg border px-4 text-sm font-medium outline-none transition-all focus-visible:ring-2 focus-visible:ring-sky-400 ${
                        bankFlowLookupMode === "exact"
                          ? "border-sky-400 bg-sky-50 text-sky-800 ring-1 ring-sky-200"
                          : "border-slate-200 bg-white text-slate-600 hover:border-sky-200 hover:bg-sky-50/40"
                      }`}
                      onClick={() => setBankFlowLookupMode("exact")}
                      aria-pressed={bankFlowLookupMode === "exact"}
                    >
                      <Search className="size-4" aria-hidden="true" />
                      精确查找
                    </button>
                    <button
                      type="button"
                      className={`flex h-11 items-center justify-center gap-2 rounded-lg border px-4 text-sm font-medium outline-none transition-all focus-visible:ring-2 focus-visible:ring-sky-400 ${
                        bankFlowLookupMode === "fuzzy"
                          ? "border-sky-400 bg-sky-50 text-sky-800 ring-1 ring-sky-200"
                          : "border-slate-200 bg-white text-slate-600 hover:border-sky-200 hover:bg-sky-50/40"
                      }`}
                      onClick={() => setBankFlowLookupMode("fuzzy")}
                      aria-pressed={bankFlowLookupMode === "fuzzy"}
                    >
                      <Search className="size-4" aria-hidden="true" />
                      模糊查找
                    </button>
                  </div>
                </fieldset>

                {bankFlowLookupMode === "exact" ? (
                  <>
                    <fieldset className="sm:col-span-2">
                      <legend className="mb-3 text-sm font-medium text-slate-700">
                        到账记录查找方式 <RequiredMark />
                      </legend>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <button
                          type="button"
                          className={`flex h-11 items-center justify-center gap-2 rounded-lg border px-4 text-sm font-medium outline-none transition-all focus-visible:ring-2 focus-visible:ring-sky-400 ${
                            bankFlowLookupMethod === "account_name"
                              ? "border-sky-400 bg-sky-50 text-sky-800 ring-1 ring-sky-200"
                              : "border-slate-200 bg-white text-slate-600 hover:border-sky-200 hover:bg-sky-50/40"
                          }`}
                          onClick={() => setBankFlowLookupMethod("account_name")}
                          aria-pressed={bankFlowLookupMethod === "account_name"}
                        >
                          <Search className="size-4" aria-hidden="true" />
                          通过到账户名查找
                        </button>
                        <button
                          type="button"
                          className={`flex h-11 items-center justify-center gap-2 rounded-lg border px-4 text-sm font-medium outline-none transition-all focus-visible:ring-2 focus-visible:ring-sky-400 ${
                            bankFlowLookupMethod === "reference_no"
                              ? "border-sky-400 bg-sky-50 text-sky-800 ring-1 ring-sky-200"
                              : "border-slate-200 bg-white text-slate-600 hover:border-sky-200 hover:bg-sky-50/40"
                          }`}
                          onClick={() => setBankFlowLookupMethod("reference_no")}
                          aria-pressed={bankFlowLookupMethod === "reference_no"}
                        >
                          <Search className="size-4" aria-hidden="true" />
                          通过流水号查找
                        </button>
                      </div>
                    </fieldset>

                    {bankFlowLookupMethod === "account_name" ? (
                      <>
                        <FormField id="arrivalDate" label="到账日期">
                          <div className="relative">
                            <CalendarClock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                            <Input id="arrivalDate" name="arrivalDate" type="date" required className={`${fieldClassName} pl-9`} />
                          </div>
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
                            className={`${fieldClassName} w-full rounded-md border px-3 text-sm text-slate-700 outline-none transition-shadow focus:border-sky-400 focus:ring-4 focus:ring-sky-100`}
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
                      <div className="relative">
                        <CalendarClock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                        <Input
                          id="arrivalMonth"
                          name="arrivalMonth"
                          type="month"
                          required
                          aria-describedby="arrival-month-help"
                          className={`${fieldClassName} pl-9`}
                        />
                      </div>
                      <p id="arrival-month-help" className="text-xs leading-5 text-slate-400">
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
              <div className="sm:col-span-2">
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
                    className="w-full resize-y rounded-md border border-sky-100 bg-white px-3 py-2.5 font-mono text-sm leading-6 text-slate-700 shadow-xs outline-none transition-[color,box-shadow] placeholder:font-sans placeholder:text-slate-400 focus:border-sky-400 focus:ring-4 focus:ring-sky-100"
                  />
                  <p id="order-nos-help" className="text-xs leading-5 text-slate-400">
                    每行填写一个订单号，空行和重复订单号会在提交时自动忽略。
                  </p>
                </FormField>
              </div>
            )}
          </div>

          {method !== "bank_flow" || bankFlowLookupMode === "exact" ? (
            <div className="grid gap-5 border-t border-slate-100 pt-7 sm:grid-cols-2">
            <FormField id="title" label="票据抬头">
              <div className="relative">
                <Building2 className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <Input id="title" name="title" required maxLength={200} placeholder="请输入单位或个人名称" className={`${fieldClassName} pl-9`} />
              </div>
            </FormField>
            <FormField id="taxNo" label="统一社会信用代码（个人请填写身份证号）">
              <Input id="taxNo" name="taxNo" required minLength={18} maxLength={18} pattern="[0-9A-Za-z]{18}" placeholder="请输入18位统一社会信用代码" className={`${fieldClassName} uppercase`} />
            </FormField>
            <FormField id="amount" label="申请开票金额" required={false}>
              <div className="relative">
                <BadgeDollarSign className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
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
                  className={`${fieldClassName} pl-9 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-500 disabled:opacity-100`}
                />
              </div>
              <p className="text-xs leading-5 text-slate-400">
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
                className="h-10 cursor-not-allowed border-slate-200 bg-slate-50 text-slate-500 focus-visible:border-slate-200 focus-visible:ring-0"
              />
            </FormField>
            <FormField id="applicantPhone" label="申请人手机号">
              <Input id="applicantPhone" name="applicantPhone" type="tel" required inputMode="numeric" pattern="1[3-9][0-9]{9}" maxLength={11} placeholder="请输入11位手机号" className={fieldClassName} />
            </FormField>
            <FormField id="applicantEmail" label="申请人邮箱" required={false}>
              <Input id="applicantEmail" name="applicantEmail" type="email" maxLength={255} placeholder="name@example.com" className={fieldClassName} />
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
                    placeholder="请输入需要补充说明的信息"
                    className="w-full resize-y rounded-md border border-sky-100 bg-white py-2.5 pl-9 pr-3 text-sm leading-6 text-slate-700 shadow-xs outline-none transition-[color,box-shadow] placeholder:text-slate-400 focus:border-sky-400 focus:ring-4 focus:ring-sky-100"
                  />
                </div>
              </FormField>
            </div>
            </div>
          ) : null}

          <div className="grid gap-5 border-t border-slate-100 pt-7 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <FormField id="paymentVoucher" label="支付凭证" required={false}>
                <input
                  ref={paymentVoucherInputRef}
                  id="paymentVoucher"
                  type="file"
                  accept={paymentVoucherAccept}
                  className="sr-only"
                  onChange={handlePaymentVoucherChange}
                />
                {paymentVoucher && paymentVoucherPreviewUrl ? (
                  <div className="flex flex-col gap-3 rounded-xl border border-sky-100 bg-sky-50/40 p-3 sm:flex-row sm:items-center">
                    <img
                      src={paymentVoucherPreviewUrl}
                      alt="支付凭证预览"
                      className="h-28 w-full rounded-lg border border-white bg-white object-contain sm:w-44"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-700">{paymentVoucher.name}</p>
                      <p className="mt-1 text-xs text-slate-400">
                        {(paymentVoucher.size / 1024 / 1024).toFixed(2)} MB · 保存时自动压缩
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-9 shrink-0 border-slate-200 bg-white text-slate-600"
                      onClick={clearPaymentVoucher}
                    >
                      <X className="size-4" aria-hidden="true" />
                      移除
                    </Button>
                  </div>
                ) : (
                  <label
                    htmlFor="paymentVoucher"
                    className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-4 py-7 text-sm font-medium text-sky-700 transition-colors hover:border-sky-400 hover:bg-sky-50 focus-within:ring-2 focus-within:ring-sky-400"
                  >
                    <ImagePlus className="size-5" aria-hidden="true" />
                    选择支付凭证图片
                  </label>
                )}
                <p className="text-xs leading-5 text-slate-400">
                  支持JPG、PNG、WebP，原图不超过10MB；保存时最长边压缩至1200px以内，单张不超过600KB。
                </p>
              </FormField>
            </div>
          </div>
        </div>

        {submitError ? (
          <div className="border-t border-rose-100 bg-rose-50 px-5 py-3 text-sm text-rose-700 sm:px-7">
            {submitError}
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-3 border-t border-sky-100 bg-sky-50/40 px-5 py-4 sm:px-7">
          <Button type="button" variant="outline" className="h-10 min-w-24 border-slate-200 bg-white" onClick={() => navigate("/invoices")}>
            取消
          </Button>
          <Button
            type="submit"
            disabled={createInvoice.isPending || createOrderInvoice.isPending || isUploadingPaymentVoucher || queuedRequestId !== null}
            className="h-10 min-w-24 bg-sky-600 text-white hover:bg-sky-700"
          >
            <Send className="size-4" aria-hidden="true" />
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-[1px]"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="invoice-submit-success-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-emerald-100 bg-white p-6 text-center shadow-2xl">
            <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
              <CircleCheckBig className="size-6" aria-hidden="true" />
            </span>
            <h2 id="invoice-submit-success-title" className="mt-4 text-lg font-semibold text-slate-900">
              {queuedMethod === "order"
                ? "订单查找中"
                : queuedLookupMode === "fuzzy"
                  ? "流水查找中"
                  : "提交成功"}
            </h2>
            <p className="mt-2 text-sm text-slate-500">
              {paymentVoucherSaved
                ? "申请和支付凭证已保存，请稍后在开票记录中查看结果"
                : "申请已进入查找队列，请稍后在开票记录中查看结果"}
            </p>
            <Button
              type="button"
              autoFocus
              className="mt-6 h-10 w-full bg-sky-600 text-white hover:bg-sky-700"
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
