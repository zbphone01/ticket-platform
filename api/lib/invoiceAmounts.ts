export type InvoiceAllocationRow = {
  status: "reserved" | "invoicing" | "invoiced" | "released";
  reservedAmount: number | string | null;
  invoicedAmount: number | string | null;
};

export type InvoiceAmountMode = "specified" | "full_available";

export function toCents(amount: number | string | null | undefined) {
  const normalized = Number(amount ?? 0);
  if (!Number.isFinite(normalized)) return 0;
  return Math.round(normalized * 100);
}

export function formatCents(cents: number) {
  return (cents / 100).toFixed(2);
}

export function resolveInvoiceRequestCents(
  amountMode: InvoiceAmountMode,
  requestedCents: number,
  availableCents: number,
) {
  return amountMode === "full_available"
    ? Math.max(0, availableCents)
    : Math.max(0, requestedCents);
}

export function calculateInvoiceAllocationSummary(
  flowAmount: number | string,
  allocations: InvoiceAllocationRow[],
) {
  const flowCents = Math.max(0, toCents(flowAmount));
  let pendingCents = 0;
  let invoicedCents = 0;

  for (const allocation of allocations) {
    if (allocation.status === "reserved" || allocation.status === "invoicing") {
      pendingCents += Math.max(0, toCents(allocation.reservedAmount));
    } else if (allocation.status === "invoiced") {
      invoicedCents += Math.max(0, toCents(allocation.invoicedAmount));
    }
  }

  return {
    flowCents,
    pendingCents,
    invoicedCents,
    availableCents: Math.max(0, flowCents - pendingCents - invoicedCents),
  };
}
