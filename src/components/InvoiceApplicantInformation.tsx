import {
  FileImage,
  Mail,
  MapPin,
  MessageSquareText,
  Phone,
  UserRound,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useAuth } from "../hooks/useAuth";

type InvoiceApplicantInformationProps = {
  requestId: number;
  applicantId: number;
  applicantName: string;
  applicantPhone: string | null;
  applicantEmail: string | null;
  mailingAddress: string | null;
  remarks: string | null;
  className?: string;
};

export function InvoiceApplicantInformation({
  requestId,
  applicantId,
  applicantName,
  applicantPhone,
  applicantEmail,
  mailingAddress,
  remarks,
  className = "",
}: InvoiceApplicantInformationProps) {
  const { user } = useAuth();
  const canViewPaymentVoucher = Number(user?.id) === applicantId
    || user?.role === "admin"
    || user?.role === "finance";
  const [paymentVoucherState, setPaymentVoucherState] = useState<"loading" | "loaded" | "unavailable">(
    canViewPaymentVoucher ? "loading" : "unavailable",
  );
  const paymentVoucherUrl = `/api/invoices/${requestId}/payment-voucher`;

  useEffect(() => {
    setPaymentVoucherState(canViewPaymentVoucher ? "loading" : "unavailable");
  }, [canViewPaymentVoucher, requestId]);

  const applicantDetails = [
    { label: "申请人姓名", value: applicantName, icon: UserRound },
    { label: "申请人手机号", value: applicantPhone || "-", icon: Phone },
    { label: "申请人邮箱", value: applicantEmail || "-", icon: Mail },
    { label: "邮寄地址", value: mailingAddress || "-", icon: MapPin },
    { label: "备注", value: remarks || "-", icon: MessageSquareText },
  ];

  return (
    <section
      className={`overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_10px_30px_rgba(69,135,173,0.06)] ${className}`}
      aria-labelledby="applicant-information-heading"
    >
      <div className="border-b border-sky-100 bg-sky-50/50 px-5 py-4 sm:px-6">
        <h2
          id="applicant-information-heading"
          className="flex items-center gap-2 text-base font-semibold text-slate-800"
        >
          <UserRound className="size-4 text-sky-600" aria-hidden="true" />
          申请人信息
        </h2>
        <p className="mt-1 text-xs text-slate-500">以下为提交开票请求时填写的联系人信息。</p>
      </div>
      <dl className="grid gap-x-8 gap-y-5 p-5 sm:grid-cols-2 sm:p-6 lg:grid-cols-3">
        {applicantDetails.map((item) => {
          const Icon = item.icon;
          return (
            <div
              className={item.label === "邮寄地址" || item.label === "备注" ? "sm:col-span-2 lg:col-span-3" : ""}
              key={item.label}
            >
              <dt className="flex items-center gap-1.5 text-xs text-slate-400">
                <Icon className="size-3.5" aria-hidden="true" />
                {item.label}
              </dt>
              <dd className="mt-1.5 whitespace-pre-wrap break-words text-sm text-slate-700">
                {item.value}
              </dd>
            </div>
          );
        })}
        <div className="sm:col-span-2 lg:col-span-3">
          <dt className="flex items-center gap-1.5 text-xs text-slate-400">
            <FileImage className="size-3.5" aria-hidden="true" />
            支付凭证
          </dt>
          <dd className="mt-2 text-sm text-slate-700">
            {!canViewPaymentVoucher ? (
              <span className="text-slate-400">无查看权限</span>
            ) : paymentVoucherState === "unavailable" ? (
              <span>-</span>
            ) : (
              <>
                {paymentVoucherState === "loading" ? (
                  <div className="flex h-28 w-full max-w-sm items-center justify-center rounded-xl border border-dashed border-sky-100 bg-sky-50/40 text-xs text-slate-400">
                    正在加载支付凭证...
                  </div>
                ) : null}
                <a
                  href={paymentVoucherUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={paymentVoucherState === "loaded"
                    ? "group block w-fit max-w-full rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                    : "hidden"}
                  aria-label="查看支付凭证"
                >
                  <img
                    src={paymentVoucherUrl}
                    alt="支付凭证"
                    className="max-h-72 max-w-full rounded-xl border border-sky-100 bg-slate-50 object-contain shadow-sm transition-shadow group-hover:shadow-md"
                    onLoad={() => setPaymentVoucherState("loaded")}
                    onError={() => setPaymentVoucherState("unavailable")}
                  />
                  <span className="mt-2 block text-xs text-sky-600">点击查看凭证</span>
                </a>
              </>
            )}
          </dd>
        </div>
      </dl>
    </section>
  );
}
