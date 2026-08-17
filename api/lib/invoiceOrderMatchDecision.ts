export type EvaluatedInvoiceOrderMatch = {
  input: string;
  orders: ReadonlyArray<{
    eligibility: {
      isEligible: boolean;
    };
  }>;
};

export function decideInvoiceOrderMatchFinalization(
  matches: ReadonlyArray<EvaluatedInvoiceOrderMatch>,
) {
  const missingInputs = matches
    .filter((match) => match.orders.length === 0)
    .map((match) => match.input);
  const canAutomaticallyConfirm = matches.length > 0
    && missingInputs.length === 0
    && matches.every((match) => (
      match.orders.length === 1 && match.orders[0].eligibility.isEligible
    ));

  return {
    missingInputs,
    canAutomaticallyConfirm,
  };
}

export function isInvoiceOrderConfirmationStatus(status: string) {
  return status === "pending_confirmation" || status === "match_failed";
}
