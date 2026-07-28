import {
  ArrowLeft,
  CheckCircle2,
  CircleDollarSign,
  Landmark,
  Link2,
  ReceiptText,
  ShieldCheck,
  ShoppingBag,
  X,
  type LucideIcon,
} from "lucide-react";
import { Navigate, useNavigate, useParams } from "react-router";
import {
  InvoiceTicketPreview,
  type InvoicePreviewData,
} from "../components/InvoicePreviewModal";
import { Button } from "../components/ui/button";

type ApplicationDetail = {
  label: string;
  value: string;
  mono?: boolean;
  strong?: boolean;
};

type FlowMatchingDetail = ApplicationDetail & {
  icon: LucideIcon;
};

type OrderMatch = {
  orderNo: string;
  paidAt: string;
  channel: string;
  amount: string;
};

type ReviewPageData = {
  auditNo: string;
  requestAmount: string;
  matchingType: "flow" | "order";
  preview: InvoicePreviewData;
  applicationDetails: ApplicationDetail[];
  flowMatchingDetails?: FlowMatchingDetail[];
  orderMatches?: OrderMatch[];
};

const reviewPages: Record<string, ReviewPageData> = {
  "1": {
    auditNo: "INV-REVIEW-0001",
    requestAmount: "¥50,000.00",
    matchingType: "flow",
    preview: {
      ticketCode: "11050126",
      payerCreditCode: "91440101MA5D4C7Q3L",
      payerName: "广州澄明实业有限公司",
      ticketNo: "0003600816",
      verificationCode: "7a1842",
      invoiceDate: "2026-07-16",
      items: [
        {
          projectCode: "997001",
          projectName: "公益性捐赠款",
          unit: "元",
          quantity: "1",
          standard: "50000.00",
          amount: "50000.00",
          remarks: "人工开票-流水匹配",
        },
      ],
      amountUppercase: "伍万元整",
      amountLowercase: "50,000.00",
      otherInfo:
        "110100\n北京市企业家环保基金会统一社会信用代码： 53110000682855355J\n申请流水：GDB20260716000628",
      receivingUnit: "北京益行环境保护基金会",
      reviewer: "待审核",
      payee: "兰新",
    },
    applicationDetails: [
      { label: "申请编号", value: "1", mono: true },
      { label: "开票方式", value: "流水开票" },
      { label: "申请来源", value: "人工开票" },
      { label: "申请时间", value: "2026-07-16 11:24:09", mono: true },
      { label: "申请金额", value: "¥50,000.00", strong: true },
      { label: "票据抬头", value: "广州澄明实业有限公司" },
    ],
    flowMatchingDetails: [
      { label: "银行", value: "广发银行", icon: Landmark },
      { label: "流水号", value: "GDB20260716000628", icon: Link2, mono: true },
      { label: "付款方", value: "广州澄明实业有限公司", icon: ReceiptText },
      { label: "到账时间", value: "2026-07-15 18:42:31", icon: CheckCircle2, mono: true },
      { label: "到账金额", value: "¥50,000.00", icon: CircleDollarSign, strong: true },
      { label: "匹配说明", value: "流水唯一，付款方与申请金额一致", icon: ShieldCheck },
    ],
  },
  "8": {
    auditNo: "INV-REVIEW-0008",
    requestAmount: "¥300.00",
    matchingType: "order",
    preview: {
      ticketCode: "11050126",
      payerCreditCode: "91110108MA01X2Y34B",
      payerName: "北京星河科技有限公司",
      ticketNo: "0003600817",
      verificationCode: "8b2951",
      invoiceDate: "2026-07-28",
      items: [
        {
          projectCode: "997001",
          projectName: "公益性捐赠款",
          unit: "元",
          quantity: "1",
          standard: "180.00",
          amount: "180.00",
          remarks: "支付宝公益-留住长江的微笑。",
        },
        {
          projectCode: "997001",
          projectName: "公益性捐赠款",
          unit: "元",
          quantity: "1",
          standard: "120.00",
          amount: "120.00",
          remarks: "支付宝公益-留住长江的微笑。",
        },
      ],
      amountUppercase: "叁佰元整",
      amountLowercase: "300.00",
      otherInfo:
        "110100\n北京市企业家环保基金会统一社会信用代码： 53110000682855355J\n匹配订单：2笔",
      receivingUnit: "北京益行环境保护基金会",
      reviewer: "待审核",
      payee: "兰新",
    },
    applicationDetails: [
      { label: "申请编号", value: "8", mono: true },
      { label: "开票方式", value: "订单开票" },
      { label: "申请来源", value: "人工开票" },
      { label: "申请时间", value: "2026-07-28 09:18:36", mono: true },
      { label: "匹配金额", value: "¥300.00", strong: true },
      { label: "票据抬头", value: "北京星河科技有限公司" },
    ],
    orderMatches: [
      {
        orderNo: "ORDER202607280001",
        paidAt: "2026-07-27 20:16:42",
        channel: "支付宝公益",
        amount: "¥180.00",
      },
      {
        orderNo: "ORDER202607280002",
        paidAt: "2026-07-28 08:05:19",
        channel: "支付宝公益",
        amount: "¥120.00",
      },
    ],
  },
};

export default function InvoiceReviewPage() {
  const navigate = useNavigate();
  const { invoiceId } = useParams();
  const review = invoiceId ? reviewPages[invoiceId] : undefined;

  if (!review) {
    return <Navigate to="/invoices" replace />;
  }

  const isOrderReview = review.matchingType === "order";
  const MatchingHeadingIcon = isOrderReview ? ShoppingBag : Link2;

  return (
    <section className="mx-auto max-w-[1280px]" aria-labelledby="invoice-review-title">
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
                id="invoice-review-title"
                className="text-xl font-semibold tracking-tight text-slate-900"
              >
                开票审核
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
                <ShieldCheck className="size-3.5" aria-hidden="true" />
                待审核
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              核对票据内容与申请匹配结果后确认开票。
            </p>
          </div>
        </div>
        <div className="rounded-lg border border-sky-100 bg-white px-3 py-2 text-xs text-slate-500 shadow-sm">
          审核单号：
          <span className="ml-1 font-mono font-medium text-slate-700">{review.auditNo}</span>
        </div>
      </div>

      <section
        className="overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_10px_30px_rgba(69,135,173,0.06)]"
        aria-labelledby="matching-result-heading"
      >
        <div className="border-b border-sky-100 bg-sky-50/50 px-5 py-4 sm:px-6">
          <h2
            id="matching-result-heading"
            className="flex items-center gap-2 text-base font-semibold text-slate-800"
          >
            <MatchingHeadingIcon className="size-4 text-sky-600" aria-hidden="true" />
            申请与{isOrderReview ? "订单" : "流水"}匹配结果
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            {isOrderReview
              ? "当前示例展示申请提交内容及匹配到的订单明细。"
              : "当前示例展示申请提交内容及匹配到的银行流水。"}
          </p>
        </div>

        <div className="grid gap-5 p-5 sm:p-6 lg:grid-cols-[0.9fr_1.1fr]">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
            <div className="mb-4 flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-lg bg-white text-slate-500 ring-1 ring-inset ring-slate-200">
                <ReceiptText className="size-4" aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-slate-800">申请提交信息</h3>
                <p className="mt-0.5 text-xs text-slate-400">申请人提交的原始开票条件</p>
              </div>
            </div>
            <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
              {review.applicationDetails.map((item) => (
                <div key={item.label}>
                  <dt className="text-xs text-slate-400">{item.label}</dt>
                  <dd
                    className={`mt-1 text-sm text-slate-700 ${
                      item.mono ? "font-mono text-xs" : ""
                    } ${item.strong ? "font-semibold tabular-nums text-slate-900" : ""}`}
                  >
                    {item.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          {isOrderReview ? (
            <div className="overflow-hidden rounded-xl border border-sky-200 bg-sky-50/20">
              <div className="flex items-center justify-between gap-3 border-b border-sky-100 bg-sky-50 px-4 py-3 sm:px-5">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-sky-600" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-sky-800">订单已匹配</h3>
                </div>
                <span className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-sky-700 ring-1 ring-inset ring-sky-200">
                  {review.orderMatches?.length ?? 0}笔订单
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[610px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-sky-100 text-xs text-slate-400">
                      <th className="px-4 py-3 font-medium sm:px-5">订单号</th>
                      <th className="px-4 py-3 font-medium">支付时间</th>
                      <th className="px-4 py-3 font-medium">支付渠道</th>
                      <th className="px-4 py-3 text-right font-medium sm:px-5">金额</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sky-100/80">
                    {review.orderMatches?.map((order) => (
                      <tr key={order.orderNo} className="text-sm text-slate-600">
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs sm:px-5">
                          {order.orderNo}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs">
                          {order.paidAt}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">{order.channel}</td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right font-semibold tabular-nums text-slate-800 sm:px-5">
                          {order.amount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between border-t border-sky-100 bg-white/70 px-4 py-3 text-sm sm:px-5">
                <span className="text-slate-500">匹配合计</span>
                <span className="font-semibold tabular-nums text-slate-900">{review.requestAmount}</span>
              </div>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-emerald-200 bg-emerald-50/30">
              <div className="flex items-center justify-between gap-3 border-b border-emerald-100 bg-emerald-50 px-4 py-3 sm:px-5">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-emerald-600" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-emerald-800">银行流水已匹配</h3>
                </div>
                <span className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
                  金额一致
                </span>
              </div>
              <dl className="grid gap-x-6 gap-y-4 p-4 sm:grid-cols-2 sm:p-5">
                {review.flowMatchingDetails?.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div className="flex items-start gap-3" key={item.label}>
                      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-white text-emerald-600 ring-1 ring-inset ring-emerald-100">
                        <Icon className="size-3.5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <dt className="text-xs text-slate-400">{item.label}</dt>
                        <dd
                          className={`mt-1 break-words text-sm text-slate-700 ${
                            item.mono ? "font-mono text-xs" : ""
                          } ${item.strong ? "font-semibold tabular-nums text-slate-900" : ""}`}
                        >
                          {item.value}
                        </dd>
                      </div>
                    </div>
                  );
                })}
              </dl>
            </div>
          )}
        </div>
      </section>

      <section
        className="mt-5 overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_10px_30px_rgba(69,135,173,0.06)]"
        aria-labelledby="ticket-preview-heading"
      >
        <div className="flex items-center justify-between border-b border-sky-100 bg-sky-50/50 px-5 py-4 sm:px-6">
          <div>
            <h2 id="ticket-preview-heading" className="text-base font-semibold text-slate-800">
              票据预览
            </h2>
            <p className="mt-1 text-xs text-slate-500">请核对票据抬头、金额和项目明细。</p>
          </div>
          <span className="rounded-lg bg-white px-3 py-1.5 text-xs text-slate-500 ring-1 ring-inset ring-sky-100">
            匹配金额 {review.requestAmount}
          </span>
        </div>
        <div className="overflow-x-auto p-4 sm:p-6">
          <InvoiceTicketPreview data={review.preview} />
        </div>
      </section>

      <div className="sticky bottom-4 z-10 mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-sky-100 bg-white/95 px-5 py-4 shadow-[0_12px_36px_rgba(48,93,125,0.14)] backdrop-blur sm:px-6">
        <p id="review-action-note" className="text-xs text-slate-400">
          当前为静态样式预览，确认开票按钮尚未接入业务流程。
        </p>
        <div className="ml-auto flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            className="h-10 min-w-24 border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            onClick={() => navigate("/invoices")}
          >
            <X className="size-4" aria-hidden="true" />
            关闭
          </Button>
          <Button
            type="button"
            aria-describedby="review-action-note"
            className="h-10 min-w-28 bg-emerald-600 text-white shadow-sm hover:bg-emerald-700"
          >
            <CheckCircle2 className="size-4" aria-hidden="true" />
            确认开票
          </Button>
        </div>
      </div>
    </section>
  );
}
