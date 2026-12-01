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
      className="invoice-applicant-information-section"
      aria-labelledby="matching-result-heading"
    >
      <div className="invoice-applicant-information-container">
        <h2
          id="matching-result-heading"
          className="section-title invoice-applicant-information-h2"
        >
          <Link2 className="ui-size-4-text-sky-600" aria-hidden="true" />
          申请与流水匹配结果
        </h2>
        <p className="invoice-applicant-information-p">
          {isWaiting
            ? "已保留当前匹配结果，待流水完成认账后才能继续开票。"
            : "本次申请金额已经在该流水的可开票余额中预占。"}
        </p>
      </div>

      <div className="invoice-request-match-result-grid">
        <div className="invoice-request-match-result-container">
          <div className="invoice-request-match-result-row">
            <span className="invoice-request-match-result-row-flex">
              <ReceiptText className="icon-small" aria-hidden="true" />
            </span>
            <div>
              <h3 className="invoice-request-match-result-h3">票据申请信息</h3>
              <p className="help-text ui-mt-0-5">本次提交的原始开票内容</p>
            </div>
          </div>
          <dl className="invoice-request-match-result-dl">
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
                <dt className="ui-text-xs-text-slate-400">{item.label}</dt>
                <dd className={`invoice-request-match-result-dd ${
                  item.mono ? "ui-font-mono-text-xs" : "ui-text-sm"
                } ${item.strong ? "invoice-request-match-result-dd-font-semibold" : ""}`}>
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <div className={`invoice-request-match-result-container-overflow-hidden ${
          isWaiting
            ? "ui-border-amber-200-bg-amber-50-30"
            : "ui-border-emerald-200-bg-emerald-50-30"
        }`}>
          <div className={`invoice-request-match-result-row-flex-items-center ${
            isWaiting
              ? "ui-border-amber-100-bg-amber-50"
              : "ui-border-emerald-100-bg-emerald-50"
          }`}>
            <div className="invoice-applicant-information-h2">
              {isWaiting ? (
                <Clock3 className="ui-size-4-text-amber-600" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="ui-size-4-text-emerald-600" aria-hidden="true" />
              )}
              <h3 className={`ui-text-sm-font-semibold ${isWaiting ? "ui-text-amber-800" : "ui-text-emerald-800"}`}>
                {isWaiting ? "银行流水已匹配，等待认账" : "银行流水已匹配并预占"}
              </h3>
            </div>
            <span className={`invoice-request-match-result-badge ${
              isWaiting
                ? "ui-text-amber-700-ring-amber-200"
                : "ui-text-emerald-700-ring-emerald-200"
            }`}>
              {isWaiting ? `${candidates.length} 条匹配结果` : "余额校验通过"}
            </span>
          </div>

          {candidates.length === 0 ? (
            <div className="invoice-request-match-result-row-flex-min-h-48">
              <div className="ui-max-w-sm-text-center">
                <AlertTriangle className="invoice-request-match-result-alert-triangle" aria-hidden="true" />
                <p className="invoice-request-match-result-p">尚未定位到具体银行流水</p>
                <p className="invoice-request-match-result-p-mt-1">
                  手动启动认账复查后，系统会按原申请条件重新查找；当前尚无可核对的流水状态。
                </p>
              </div>
            </div>
          ) : (
            <div className="ui-divide-y-divide-slate-100">
              {candidates.map((candidate) => (
                <div className="ui-p-4-sm-p-5" key={candidate.id}>
                  <dl className="invoice-request-match-result-dl">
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
                        <div className="invoice-request-match-result-row-flex-items-start" key={item.label}>
                          <span className={`invoice-request-match-result-row-mt-0-5 ${
                            isWaiting
                              ? "ui-text-amber-600-ring-amber-100"
                              : "ui-text-emerald-600-ring-emerald-100"
                          }`}>
                            <Icon className="ui-size-3-5" aria-hidden="true" />
                          </span>
                          <div className="ui-min-w-0">
                            <dt className="ui-text-xs-text-slate-400">{item.label}</dt>
                            <dd className={`invoice-request-match-result-dd ${
                              item.mono ? "ui-font-mono-text-xs" : "ui-text-sm"
                            }`}>
                              {item.value}
                            </dd>
                          </div>
                        </div>
                      );
                    })}
                  </dl>

                  {isWaiting ? (
                    <div className="invoice-request-match-result-row-mt-4">
                      <AlertTriangle className="invoice-request-match-result-alert-triangle-mt-0-5" aria-hidden="true" />
                      <p>{waitingReason(candidate)}</p>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}

          {titleMismatch && selectedCandidate ? (
            <div className="invoice-request-match-result-row-mx-4">
              <AlertTriangle className="invoice-request-match-result-alert-triangle-mt-0-5-size-4" aria-hidden="true" />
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
