export type InvoiceOrderIdentifierType =
  | "primary_order"
  | "financial_flow"
  | "business_flow"
  | "merchant_order";

export type InvoiceOrderFieldSnapshot = {
  version: 1;
  primaryOrder: string;
  financialFlow: string;
  businessFlow: string;
  merchantOrder: string;
};

export function normalizeInvoiceOrderIdentifier(value: unknown) {
  return String(value ?? "")
    .replace(/^\uFEFF/, "")
    .trim()
    .replace(/^[`'"]+/, "")
    .replace(/[`'"]+$/, "")
    .trim();
}

function parseJsonObject(value: unknown): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === "object" && !Buffer.isBuffer(value)) return value as Record<string, unknown>;
  try {
    const parsed = JSON.parse(Buffer.isBuffer(value) ? value.toString("utf8") : String(value));
    return parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

export function normalizeInvoiceOrderFieldSnapshot(value: unknown): InvoiceOrderFieldSnapshot {
  const snapshot = parseJsonObject(value);
  return {
    version: 1,
    primaryOrder: normalizeInvoiceOrderIdentifier(snapshot.primaryOrder),
    financialFlow: normalizeInvoiceOrderIdentifier(snapshot.financialFlow),
    businessFlow: normalizeInvoiceOrderIdentifier(snapshot.businessFlow),
    merchantOrder: normalizeInvoiceOrderIdentifier(snapshot.merchantOrder),
  };
}

export function collectInvoiceOrderIdentifiers(input: {
  rawData: unknown;
  billNo?: string | null;
  fieldSnapshot: unknown;
}) {
  const rawData = parseJsonObject(input.rawData);
  const snapshot = normalizeInvoiceOrderFieldSnapshot(input.fieldSnapshot);
  const identifiers: Array<{
    identifierType: InvoiceOrderIdentifierType;
    identifierValue: string;
  }> = [];

  const add = (identifierType: InvoiceOrderIdentifierType, fieldName: string, fallback?: unknown) => {
    const value = normalizeInvoiceOrderIdentifier(fieldName ? rawData[fieldName] : fallback);
    if (!value || value.length > 100) return;
    identifiers.push({ identifierType, identifierValue: value });
  };

  const primaryValue = snapshot.primaryOrder
    ? normalizeInvoiceOrderIdentifier(rawData[snapshot.primaryOrder])
    : "";
  add("primary_order", "", primaryValue || input.billNo);
  if (snapshot.financialFlow) add("financial_flow", snapshot.financialFlow);
  if (snapshot.businessFlow) add("business_flow", snapshot.businessFlow);
  if (snapshot.merchantOrder) add("merchant_order", snapshot.merchantOrder);
  return identifiers;
}

export function buildRecognizedInvoiceOrderProjection(input: {
  rawData: unknown;
  billNo?: string | null;
  fieldSnapshot: unknown;
}) {
  const values = new Map(
    collectInvoiceOrderIdentifiers(input)
      .map((item) => [item.identifierType, item.identifierValue] as const),
  );
  return {
    primaryOrderNo: values.get("primary_order") || null,
    financialFlowNo: values.get("financial_flow") || null,
    businessFlowNo: values.get("business_flow") || null,
    merchantOrderNo: values.get("merchant_order") || null,
  };
}

export function normalizeInvoiceOrderInputs(values: unknown[]) {
  return Array.from(new Set(values
    .map(normalizeInvoiceOrderIdentifier)
    .filter((value) => value.length > 0 && value.length <= 100)));
}
