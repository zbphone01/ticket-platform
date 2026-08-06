import {
  AlertTriangle,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  Landmark,
  Link2,
  ReceiptText,
} from "lucide-react";

export type InvoiceRequestMatchSummary = {
  submittedAt: string;
  lookupMode: "exact" | "fuzzy";
  lookupMethod: "account_name_date" | "bank_reference" | "account_name_month_keyword";
  arrivalDate: string | null;
  arrivalMonth: string | null;
  accountName: string | null;
  bankName: string | null;
  referenceNo: string | null;
  amountMode: "specified" | "full_available" | "unspecified";
  title: string | null;
  taxNo: string | null;
  requestedAmount: number;
};

export type InvoiceFlowMatchCandidate = {
  id: number;
  bankFlowId: number;
  bankName: string;
  referenceNo: string;
  transactionTime: string;
  counterpartyName: string | null;
  flowAmount: number;
  pendingAmount: number;
  invoicedAmount: number;
  availableAmount: number;
  isEligible: boolean;
  exclusionCode: string | null;
  exclusionMessage: string | null;
  isSelected: boolean;
};

function formatAmount(amount: number) {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: 2,
  }).format(amount);
}

function formatRequestedAmount(request: InvoiceRequestMatchSummary) {
  if (request.amountMode === "unspecified") return "-";
  if (request.amountMode === "full_available") {
    return request.requestedAmount > 0
      ? `${formatAmount(request.requestedAmount)}（流水剩余全额）`
      : "到账可开票全额（匹配后确定）";
  }
  return formatAmount(request.requestedAmount);
}

function waitingReason(candidate: InvoiceFlowMatchCandidate) {
  if (candidate.exclusionCode === "FLOW_DETAIL_RECOGNITION") {
    return "该银行到账属于明细认账，不支持流水开票";
  }
  if (candidate.exclusionCode === "FLOW_NOT_RECOGNIZED") {
    return "该流水未认账，暂不能开票";
  }
  return candidate.exclusionMessage || "该流水当前暂不能开票";
}

export function InvoiceRequestMatchResult({
  request,
  candidates,
  mode,
}: {
  request: InvoiceRequestMatchSummary;
  candidates: InvoiceFlowMatchCandidate[];
  mode: "waiting" | "review";
}) {
  const isWaiting = mode === "waiting";
  const selectedCandidate = candidates.find((candidate) => candidate.isSelected) ?? candidates[0];
  const titleMismatch = !isWaiting
    && Boolean(selectedCandidate)
    && Boolean(request.title)
    && request.title?.trim() !== (selectedCandidate?.counterpartyName || "").trim();
  const matchingCondition = request.lookupMode === "fuzzy"
    ? [request.arrivalMonth, request.accountName].filter(Boolean).join("/")
    : request.lookupMethod === "account_name_date"
      ? [request.arrivalDate, request.accountName].filter(Boolean).join("/")
      : [request.bankName, request.referenceNo].filter(Boolean).join("/");

  return (
    <section
      className="overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_10px_30px_rgba(69,135,173,0.06)]"
      aria-labelledby="matching-result-heading"
    >
      <div className="border-b border-sky-100 bg-sky-50/50 px-5 py-4 sm:px-6">
        <h2
          id="matching-result-heading"
          className="flex items-center gap-2 text-base font-semibold text-slate-800"
        >
          <Link2 className="size-4 text-sky-600" aria-hidden="true" />
          申请与流水匹配结果
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          {isWaiting
            ? "已保留当前匹配结果，待流水完成认账后才能继续开票。"
            : "本次申请金额已经在该流水的可开票余额中预占。"}
        </p>
      </div>

      <div className="grid gap-5 p-5 sm:p-6 lg:grid-cols-[0.9fr_1.1fr]">
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
          <div className="mb-4 flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-lg bg-white text-slate-500 ring-1 ring-inset ring-slate-200">
              <ReceiptText className="size-4" aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-slate-800">票据申请信息</h3>
              <p className="mt-0.5 text-xs text-slate-400">本次提交的原始开票内容</p>
            </div>
          </div>
          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            {[
              { label: "申请时间", value: request.submittedAt },
              { label: "申请来源", value: "人工开票" },
              { label: "开票方式", value: "流水开票" },
              { label: "匹配条件", value: matchingCondition || "-" },
              { label: "票据抬头", value: request.title || "-" },
              { label: "统一社会信用代码", value: request.taxNo || "-", mono: true },
              { label: "申请开票金额", value: formatRequestedAmount(request), strong: true },
            ].map((item) => (
              <div key={item.label}>
                <dt className="text-xs text-slate-400">{item.label}</dt>
                <dd className={`mt-1 break-words text-slate-700 ${
                  item.mono ? "font-mono text-xs" : "text-sm"
                } ${item.strong ? "font-semibold tabular-nums text-slate-900" : ""}`}>
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <div className={`overflow-hidden rounded-xl border ${
          isWaiting
            ? "border-amber-200 bg-amber-50/30"
            : "border-emerald-200 bg-emerald-50/30"
        }`}>
          <div className={`flex items-center justify-between gap-3 border-b px-4 py-3 sm:px-5 ${
            isWaiting
              ? "border-amber-100 bg-amber-50"
              : "border-emerald-100 bg-emerald-50"
          }`}>
            <div className="flex items-center gap-2">
              {isWaiting ? (
                <Clock3 className="size-4 text-amber-600" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="size-4 text-emerald-600" aria-hidden="true" />
              )}
              <h3 className={`text-sm font-semibold ${isWaiting ? "text-amber-800" : "text-emerald-800"}`}>
                {isWaiting ? "银行流水已匹配，等待认账" : "银行流水已匹配并预占"}
              </h3>
            </div>
            <span className={`rounded-full bg-white px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${
              isWaiting
                ? "text-amber-700 ring-amber-200"
                : "text-emerald-700 ring-emerald-200"
            }`}>
              {isWaiting ? `${candidates.length} 条匹配结果` : "余额校验通过"}
            </span>
          </div>

          {candidates.length === 0 ? (
            <div className="flex min-h-48 items-center justify-center p-5">
              <div className="max-w-sm text-center">
                <AlertTriangle className="mx-auto size-6 text-amber-500" aria-hidden="true" />
                <p className="mt-3 text-sm font-medium text-amber-800">尚未定位到具体银行流水</p>
                <p className="mt-1 text-xs leading-5 text-amber-700">
                  手动启动认账复查后，系统会按原申请条件重新查找；当前尚无可核对的流水状态。
                </p>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {candidates.map((candidate) => (
                <div className="p-4 sm:p-5" key={candidate.id}>
                  <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                    {[
                      { label: "银行", value: candidate.bankName, icon: Landmark, mono: false },
                      { label: "流水号", value: candidate.referenceNo, icon: Link2, mono: true },
                      { label: "到账户名", value: candidate.counterpartyName || "-", icon: ReceiptText, mono: false },
                      { label: "到账时间", value: candidate.transactionTime, icon: CheckCircle2, mono: true },
                      { label: "流水到账金额", value: formatAmount(candidate.flowAmount), icon: CircleDollarSign, mono: false },
                      ...(isWaiting ? [] : [
                        { label: "本次预占金额", value: formatAmount(request.requestedAmount), icon: CircleDollarSign, mono: false },
                        { label: "历史已开票金额", value: formatAmount(candidate.invoicedAmount), icon: CircleDollarSign, mono: false },
                        { label: "预占后可开票金额", value: formatAmount(candidate.availableAmount), icon: CircleDollarSign, mono: false },
                      ]),
                    ].map((item) => {
                      const Icon = item.icon;
                      return (
                        <div className="flex items-start gap-3" key={item.label}>
                          <span className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-white ring-1 ring-inset ${
                            isWaiting
                              ? "text-amber-600 ring-amber-100"
                              : "text-emerald-600 ring-emerald-100"
                          }`}>
                            <Icon className="size-3.5" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <dt className="text-xs text-slate-400">{item.label}</dt>
                            <dd className={`mt-1 break-words text-slate-700 ${
                              item.mono ? "font-mono text-xs" : "text-sm"
                            }`}>
                              {item.value}
                            </dd>
                          </div>
                        </div>
                      );
                    })}
                  </dl>

                  {isWaiting ? (
                    <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-white/80 px-3 py-2.5 text-xs leading-5 text-amber-800">
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                      <p>{waitingReason(candidate)}</p>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}

          {titleMismatch && selectedCandidate ? (
            <div className="mx-4 mb-4 flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs leading-5 text-amber-800 sm:mx-5 sm:mb-5">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
              <p>
                申请抬头“{request.title}”与到账户名“{selectedCandidate.counterpartyName}”不一致，
                请在确认开票前复核。
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
