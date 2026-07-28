import { useState } from "react";
import { AlertCircle, CircleCheckBig, Clock3, LoaderCircle, Plus, ShieldCheck } from "lucide-react";
import { Link, useLocation } from "react-router";
import InvoicePreviewModal, { type InvoicePreviewData } from "../components/InvoicePreviewModal";
import { Button } from "../components/ui/button";

type InvoiceStatus =
  | "queued"
  | "waiting_recognition"
  | "matching"
  | "pending_review"
  | "invoicing"
  | "invoice_success"
  | "match_failed";

export type InvoicePreviewRecord = {
  id: number;
  requestTime: string;
  source: string;
  method: "流水开票" | "订单开票";
  bank: string;
  referenceNo: string;
  orderNo: string;
  amount: number;
  title: string;
  taxNo: string;
  status: InvoiceStatus;
  invoicePreview?: InvoicePreviewData;
};

const previewRecords: InvoicePreviewRecord[] = [
  {
    id: 8,
    requestTime: "2026-07-28 09:18:36",
    source: "人工开票",
    method: "订单开票",
    bank: "-",
    referenceNo: "-",
    orderNo: "ORDER202607280001\nORDER202607280002",
    amount: 300,
    title: "北京星河科技有限公司",
    taxNo: "91110108MA01X2Y34B",
    status: "pending_review",
  },
  {
    id: 7,
    requestTime: "2026-07-27 00:30:12",
    source: "人工开票",
    method: "订单开票",
    bank: "-",
    referenceNo: "-",
    orderNo: "ORDER202607270001",
    amount: 10,
    title: "北京益行环境保护基金会",
    taxNo: "53110000MJ0173628B",
    status: "invoicing",
    invoicePreview: {
      ticketCode: "11050126",
      payerCreditCode: "231027********5520",
      payerName: "林玉婷",
      ticketNo: "0003600815",
      verificationCode: "4d7920",
      invoiceDate: "2026-07-24",
      items: [
        {
          projectCode: "997001",
          projectName: "公益性捐赠款",
          unit: "元",
          quantity: "1",
          standard: "9.00",
          amount: "9.00",
          remarks: "支付宝公益-留住长江的微笑。",
        },
        {
          projectCode: "997001",
          projectName: "公益性捐赠款",
          unit: "元",
          quantity: "1",
          standard: "1.00",
          amount: "1.00",
          remarks: "支付宝公益-留住长江的微笑。",
        },
      ],
      amountUppercase: "壹拾元整",
      amountLowercase: "10.00",
      otherInfo:
        "110100\n北京市企业家环保基金会统一社会信用代码： 53110000682855355J\n其中1元为2025年度捐赠",
      receivingUnit: "北京益行环境保护基金会",
      reviewer: "赵红艳",
      payee: "兰新",
    },
  },
  {
    id: 6,
    requestTime: "2026-07-22 16:42:08",
    source: "人工开票",
    method: "流水开票",
    bank: "中国工商银行",
    referenceNo: "ICBC2026072200186",
    orderNo: "-",
    amount: 12500,
    title: "北京青禾公益发展中心",
    taxNo: "52110000MJ0175267K",
    status: "invoice_success",
  },
  {
    id: 5,
    requestTime: "2026-07-22 15:56:31",
    source: "人工开票",
    method: "订单开票",
    bank: "-",
    referenceNo: "-",
    orderNo: "4200002748202607221038",
    amount: 328.5,
    title: "深圳市远山科技有限公司",
    taxNo: "91440300MA5F7N2G8Q",
    status: "matching",
  },
  {
    id: 4,
    requestTime: "2026-07-22 10:18:45",
    source: "人工开票",
    method: "流水开票",
    bank: "招商银行",
    referenceNo: "CMB20260721009351",
    orderNo: "-",
    amount: 4600,
    title: "上海知行文化传播有限公司",
    taxNo: "91310115MA1K4D6T2P",
    status: "waiting_recognition",
  },
  {
    id: 3,
    requestTime: "2026-07-18 14:05:22",
    source: "人工开票",
    method: "订单开票",
    bank: "-",
    referenceNo: "-",
    orderNo: "WX202607180008317",
    amount: 980,
    title: "杭州云帆信息服务有限公司",
    taxNo: "91330108MA2B1W6H5E",
    status: "queued",
  },
  {
    id: 2,
    requestTime: "2026-04-08 09:36:17",
    source: "人工开票",
    method: "订单开票",
    bank: "-",
    referenceNo: "-",
    orderNo: "ALI20260408019625",
    amount: 2000,
    title: "成都明川商务咨询有限公司",
    taxNo: "91510100MA6C8Y9R4N",
    status: "match_failed",
  },
  {
    id: 1,
    requestTime: "2026-07-16 11:24:09",
    source: "人工开票",
    method: "流水开票",
    bank: "广发银行",
    referenceNo: "GDB20260716000628",
    orderNo: "-",
    amount: 50000,
    title: "广州澄明实业有限公司",
    taxNo: "91440101MA5D4C7Q3L",
    status: "pending_review",
  },
];

const statusStyles: Record<InvoiceStatus, {
  label: string;
  icon: typeof Clock3;
  className: string;
}> = {
  queued: {
    label: "排队中",
    icon: Clock3,
    className: "bg-slate-100 text-slate-600 ring-slate-200",
  },
  waiting_recognition: {
    label: "等待认账",
    icon: Clock3,
    className: "bg-amber-50 text-amber-700 ring-amber-200",
  },
  matching: {
    label: "匹配中",
    icon: LoaderCircle,
    className: "bg-sky-50 text-sky-700 ring-sky-200",
  },
  pending_review: {
    label: "待审核",
    icon: ShieldCheck,
    className: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  },
  invoicing: {
    label: "开票中",
    icon: LoaderCircle,
    className: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  },
  invoice_success: {
    label: "开票成功",
    icon: CircleCheckBig,
    className: "bg-green-50 text-green-700 ring-green-200",
  },
  match_failed: {
    label: "匹配失败",
    icon: AlertCircle,
    className: "bg-rose-50 text-rose-700 ring-rose-200",
  },
};

function formatAmount(amount: number) {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: 2,
  }).format(amount);
}

function StatusBadge({
  status,
  onClick,
  to,
}: {
  status: InvoiceStatus;
  onClick?: () => void;
  to?: string;
}) {
  const config = statusStyles[status];
  const Icon = config.icon;
  const content = (
    <>
      <Icon
        className={`size-3.5 ${status === "matching" || status === "invoicing" ? "animate-spin" : ""}`}
        aria-hidden="true"
      />
      {config.label}
    </>
  );

  if (to) {
    return (
      <Link
        aria-label={`${config.label}，点击进入审核页`}
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 ${config.className}`}
        to={to}
      >
        {content}
      </Link>
    );
  }

  if (onClick) {
    return (
      <button
        aria-label="开票中，点击查看开票信息"
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 ${config.className}`}
        onClick={onClick}
        type="button"
      >
        {content}
      </button>
    );
  }

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${config.className}`}>
      {content}
    </span>
  );
}

export default function InvoiceRecordsPage() {
  const location = useLocation();
  const [previewRecord, setPreviewRecord] = useState<InvoicePreviewRecord | null>(null);
  const submittedRecord = (location.state as { submittedRecord?: InvoicePreviewRecord } | null)?.submittedRecord;
  const records = submittedRecord ? [submittedRecord, ...previewRecords] : previewRecords;

  return (
    <section aria-label="开票记录">
      <div className="mb-4 flex justify-end">
        <Button asChild className="h-10 rounded-lg bg-sky-600 px-4 text-white shadow-sm hover:bg-sky-700">
          <Link to="/invoices/new">
            <Plus className="size-4" aria-hidden="true" />
            人工开票
          </Link>
        </Button>
      </div>

      {submittedRecord ? (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
          页面演示申请已加入开票队列，当前状态为“排队中”。
        </div>
      ) : null}

      <div className="overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_10px_30px_rgba(69,135,173,0.06)]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1520px] border-collapse text-left">
            <thead>
              <tr className="border-b border-sky-100 bg-sky-50/70 text-xs font-semibold text-slate-500">
                <th className="px-5 py-4">ID</th>
                <th className="px-5 py-4">请求时间</th>
                <th className="px-5 py-4">开票来源</th>
                <th className="px-5 py-4">开票方式</th>
                <th className="px-5 py-4">银行</th>
                <th className="px-5 py-4">流水号</th>
                <th className="px-5 py-4">订单号</th>
                <th className="px-5 py-4 text-right">开票金额</th>
                <th className="px-5 py-4">开票信息</th>
                <th className="px-5 py-4">状态</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {records.map((record) => (
                <tr key={record.id} className="text-sm text-slate-600 transition-colors hover:bg-sky-50/40">
                  <td className="whitespace-nowrap px-5 py-4 font-mono text-xs text-slate-500">{record.id}</td>
                  <td className="whitespace-nowrap px-5 py-4 text-xs tabular-nums text-slate-500">
                    {record.requestTime}
                  </td>
                  <td className="whitespace-nowrap px-5 py-4">{record.source}</td>
                  <td className="whitespace-nowrap px-5 py-4">{record.method}</td>
                  <td className="whitespace-nowrap px-5 py-4">{record.bank}</td>
                  <td className="px-5 py-4 font-mono text-xs text-slate-500">{record.referenceNo}</td>
                  <td className="px-5 py-4 font-mono text-xs text-slate-500">
                    <span className="block whitespace-pre-line leading-5">{record.orderNo}</span>
                  </td>
                  <td className="whitespace-nowrap px-5 py-4 text-right font-semibold tabular-nums text-slate-800">
                    {formatAmount(record.amount)}
                  </td>
                  <td className="px-5 py-4">
                    <p className="font-medium text-slate-700">{record.title}</p>
                    <p className="mt-1 font-mono text-xs text-slate-400">{record.taxNo}</p>
                  </td>
                  <td className="whitespace-nowrap px-5 py-4">
                    <StatusBadge
                      onClick={
                        record.status === "invoicing" && record.invoicePreview
                          ? () => setPreviewRecord(record)
                          : undefined
                      }
                      status={record.status}
                      to={
                        record.status === "pending_review"
                          ? `/invoices/${record.id}/review`
                          : undefined
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {previewRecord?.invoicePreview ? (
        <InvoicePreviewModal
          data={previewRecord.invoicePreview}
          onClose={() => setPreviewRecord(null)}
        />
      ) : null}
    </section>
  );
}
