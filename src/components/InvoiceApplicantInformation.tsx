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
      className={`invoice-applicant-information-section ${className}`}
      aria-labelledby="applicant-information-heading"
    >
      <div className="invoice-applicant-information-container">
        <h2
          id="applicant-information-heading"
          className="section-title invoice-applicant-information-h2"
        >
          <UserRound className="ui-size-4-text-sky-600" aria-hidden="true" />
          申请人信息
        </h2>
        <p className="invoice-applicant-information-p">以下为提交开票请求时填写的联系人信息。</p>
      </div>
      <dl className="invoice-applicant-information-dl">
        {applicantDetails.map((item) => {
          const Icon = item.icon;
          return (
            <div
              className={item.label === "邮寄地址" || item.label === "备注" ? "ui-sm-col-span-2-lg-col-span-3" : ""}
              key={item.label}
            >
              <dt className="invoice-applicant-information-dt">
                <Icon className="ui-size-3-5" aria-hidden="true" />
                {item.label}
              </dt>
              <dd className="invoice-applicant-information-dd">
                {item.value}
              </dd>
            </div>
          );
        })}
        <div className="ui-sm-col-span-2-lg-col-span-3">
          <dt className="invoice-applicant-information-dt">
            <FileImage className="ui-size-3-5" aria-hidden="true" />
            支付凭证
          </dt>
          <dd className="invoice-applicant-information-dd-mt-2">
            {!canViewPaymentVoucher ? (
              <span className="ui-text-slate-400">无查看权限</span>
            ) : paymentVoucherState === "unavailable" ? (
              <span>-</span>
            ) : (
              <>
                {paymentVoucherState === "loading" ? (
                  <div className="invoice-applicant-information-row">
                    正在加载支付凭证...
                  </div>
                ) : null}
                <a
                  href={paymentVoucherUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={paymentVoucherState === "loaded"
                    ? "group invoice-applicant-information-a"
                    : "ui-hidden"}
                  aria-label="查看支付凭证"
                >
                  <img
                    src={paymentVoucherUrl}
                    alt="支付凭证"
                    className="invoice-applicant-information-img"
                    onLoad={() => setPaymentVoucherState("loaded")}
                    onError={() => setPaymentVoucherState("unavailable")}
                  />
                  <span className="invoice-applicant-information-label">点击查看凭证</span>
                </a>
              </>
            )}
          </dd>
        </div>
      </dl>
    </section>
  );
}
