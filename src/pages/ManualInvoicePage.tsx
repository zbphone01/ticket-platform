import { ArrowLeft, Building2, Landmark, MapPin, ReceiptText, Send } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import type { InvoicePreviewRecord } from "./InvoiceRecordsPage";

type InvoiceMethod = "bank_flow" | "order";

const fieldClassName = "h-10 border-sky-100 bg-white focus-visible:border-sky-400 focus-visible:ring-sky-100";
let nextPreviewRecordId = 9;

function RequiredMark() {
  return <span className="text-rose-500" aria-hidden="true">*</span>;
}

function formatLocalDateTime(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");

  return [
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`,
  ].join(" ");
}

function FormField({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-slate-700">
        {label}
        <RequiredMark />
      </Label>
      {children}
    </div>
  );
}

export default function ManualInvoicePage() {
  const navigate = useNavigate();
  const [method, setMethod] = useState<InvoiceMethod>("bank_flow");

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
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
    const submittedAt = new Date();
    const submittedRecord: InvoicePreviewRecord = {
      id: nextPreviewRecordId++,
      requestTime: formatLocalDateTime(submittedAt),
      source: "人工开票",
      method: method === "bank_flow" ? "流水开票" : "订单开票",
      bank: method === "bank_flow" ? String(formData.get("bank") || "-") : "-",
      referenceNo: method === "bank_flow" ? String(formData.get("referenceNo") || "-") : "-",
      orderNo: method === "order" ? orderNos.join("\n") : "-",
      amount: 0,
      title: String(formData.get("title") || "-"),
      taxNo: String(formData.get("taxNo") || "-"),
      status: "queued",
    };

    navigate("/invoices", { state: { submittedRecord } });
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
                  <span className="mt-1 block text-xs text-slate-500">按银行和流水号查找到款记录</span>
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
                <FormField id="bank" label="银行">
                  <select
                    id="bank"
                    name="bank"
                    required
                    defaultValue=""
                    className={`${fieldClassName} w-full rounded-md border px-3 text-sm text-slate-700 outline-none transition-shadow focus:border-sky-400 focus:ring-4 focus:ring-sky-100`}
                  >
                    <option value="" disabled>请选择银行</option>
                    <option>中国工商银行</option>
                    <option>中国建设银行</option>
                    <option>招商银行</option>
                    <option>广发银行</option>
                  </select>
                </FormField>
                <FormField id="referenceNo" label="流水号">
                  <Input id="referenceNo" name="referenceNo" required maxLength={100} placeholder="请输入银行流水号" className={fieldClassName} />
                </FormField>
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

          <div className="grid gap-5 border-t border-slate-100 pt-7 sm:grid-cols-2">
            <FormField id="title" label="票据抬头">
              <div className="relative">
                <Building2 className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <Input id="title" name="title" required maxLength={200} placeholder="请输入单位或个人名称" className={`${fieldClassName} pl-9`} />
              </div>
            </FormField>
            <FormField id="taxNo" label="统一社会信用代码">
              <Input id="taxNo" name="taxNo" required minLength={18} maxLength={18} pattern="[0-9A-Za-z]{18}" placeholder="请输入18位统一社会信用代码" className={`${fieldClassName} uppercase`} />
            </FormField>
            <FormField id="applicantName" label="申请人姓名">
              <Input id="applicantName" name="applicantName" required maxLength={100} placeholder="请输入申请人姓名" className={fieldClassName} />
            </FormField>
            <FormField id="applicantPhone" label="申请人手机号">
              <Input id="applicantPhone" name="applicantPhone" type="tel" required inputMode="numeric" pattern="1[3-9][0-9]{9}" maxLength={11} placeholder="请输入11位手机号" className={fieldClassName} />
            </FormField>
            <FormField id="applicantEmail" label="申请人邮箱">
              <Input id="applicantEmail" name="applicantEmail" type="email" required maxLength={255} placeholder="name@example.com" className={fieldClassName} />
            </FormField>
            <div className="sm:col-span-2">
              <FormField id="mailingAddress" label="邮寄地址">
                <div className="relative">
                  <MapPin className="pointer-events-none absolute left-3 top-3 size-4 text-slate-400" aria-hidden="true" />
                  <textarea
                    id="mailingAddress"
                    name="mailingAddress"
                    required
                    rows={3}
                    maxLength={500}
                    placeholder="请输入省、市、区及详细街道门牌信息"
                    className="w-full resize-y rounded-md border border-sky-100 bg-white py-2.5 pl-9 pr-3 text-sm leading-6 text-slate-700 shadow-xs outline-none transition-[color,box-shadow] placeholder:text-slate-400 focus:border-sky-400 focus:ring-4 focus:ring-sky-100"
                  />
                </div>
              </FormField>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-sky-100 bg-sky-50/40 px-5 py-4 sm:px-7">
          <Button type="button" variant="outline" className="h-10 min-w-24 border-slate-200 bg-white" onClick={() => navigate("/invoices")}>
            取消
          </Button>
          <Button type="submit" className="h-10 min-w-24 bg-sky-600 text-white hover:bg-sky-700">
            <Send className="size-4" aria-hidden="true" />
            提交
          </Button>
        </div>
      </form>
    </section>
  );
}
