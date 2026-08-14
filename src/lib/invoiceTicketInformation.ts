const BASE_OTHER_INFORMATION = [
  "110100",
  "北京市企业家环保基金会统一社会信用代码： 53110000682855355J",
];

export type InvoiceTicketInformationInput = {
  autoFillProjectInfo: boolean;
  autoFillDonationDate: boolean;
  recognitionProjectNames: string[];
  donationDate: string;
};

export type InvoiceTicketIdentityInput = {
  ticketCodeSnapshot: string | null | undefined;
  reviewerModeSnapshot: "review_account" | "custom" | null | undefined;
  customReviewerSnapshot: string | null | undefined;
  payeeSnapshot: string | null | undefined;
  reviewerAccount: string | null | undefined;
  currentReviewerAccount?: string | null;
  legacyTicketCode: string;
  legacyReviewer: string;
  legacyPayee: string;
};

export function formatRecognitionProjectSummary(projectNames: string[]) {
  const uniqueNames = Array.from(new Set(
    projectNames.map((name) => name.trim()).filter(Boolean),
  ));
  if (uniqueNames.length === 0) return "-";
  return `${uniqueNames[0]}${uniqueNames.length > 1 ? " 等" : ""}`;
}

export function buildInvoiceTicketInformation({
  autoFillProjectInfo,
  autoFillDonationDate,
  recognitionProjectNames,
  donationDate,
}: InvoiceTicketInformationInput) {
  return {
    remarks: autoFillProjectInfo
      ? formatRecognitionProjectSummary(recognitionProjectNames)
      : "",
    otherInfo: [
      ...BASE_OTHER_INFORMATION,
      ...(autoFillDonationDate ? [`捐赠日期：${donationDate}`] : []),
    ].join("\n"),
  };
}

function configuredValue(value: string | null | undefined) {
  return value?.trim() || "-";
}

export function resolveInvoiceTicketIdentity({
  ticketCodeSnapshot,
  reviewerModeSnapshot,
  customReviewerSnapshot,
  payeeSnapshot,
  reviewerAccount,
  currentReviewerAccount,
  legacyTicketCode,
  legacyReviewer,
  legacyPayee,
}: InvoiceTicketIdentityInput) {
  const reviewer = reviewerModeSnapshot === "custom"
    ? configuredValue(customReviewerSnapshot)
    : reviewerModeSnapshot === "review_account"
      ? configuredValue(reviewerAccount || currentReviewerAccount || "待审核")
      : legacyReviewer;
  return {
    ticketCode: ticketCodeSnapshot === null || ticketCodeSnapshot === undefined
      ? legacyTicketCode
      : configuredValue(ticketCodeSnapshot),
    reviewer,
    payee: payeeSnapshot === null || payeeSnapshot === undefined
      ? legacyPayee
      : configuredValue(payeeSnapshot),
  };
}
