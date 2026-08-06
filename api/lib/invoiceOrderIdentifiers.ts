export type InvoiceOrderIdentifierType =
  | "order_no"
  | "other_order_no_1"
  | "other_order_no_2";

export type InvoiceOrderIdentifierSnapshot = {
  type: InvoiceOrderIdentifierType;
  value: string;
  fieldName: string;
};

export type InvoiceOrderFieldSnapshot = {
  version: 2;
  orderNo: string;
  otherOrderNo1: string;
  otherOrderNo2: string;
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
    version: 2,
    orderNo: normalizeInvoiceOrderIdentifier(snapshot.orderNo),
    otherOrderNo1: normalizeInvoiceOrderIdentifier(snapshot.otherOrderNo1),
    otherOrderNo2: normalizeInvoiceOrderIdentifier(snapshot.otherOrderNo2),
  };
}

const fallbackIdentifierFieldNames: Record<InvoiceOrderIdentifierType, string> = {
  order_no: "订单号",
  other_order_no_1: "其他单号1",
  other_order_no_2: "其他单号2",
};

function isInvoiceOrderIdentifierType(value: string): value is InvoiceOrderIdentifierType {
  return Object.prototype.hasOwnProperty.call(fallbackIdentifierFieldNames, value);
}

function normalizeInvoiceOrderIdentifierType(value: unknown): InvoiceOrderIdentifierType | null {
  const type = String(value || "");
  if (isInvoiceOrderIdentifierType(type)) return type;
  if (type === "primary_order") return "order_no";
  if (type === "financial_flow") return "other_order_no_1";
  if (type === "business_flow") return "other_order_no_2";
  return null;
}

export function labelInvoiceOrderIdentifiers(
  values: unknown[],
  fieldSnapshot: unknown,
): InvoiceOrderIdentifierSnapshot[] {
  const snapshot = normalizeInvoiceOrderFieldSnapshot(fieldSnapshot);
  const configuredFieldNames: Record<InvoiceOrderIdentifierType, string> = {
    order_no: snapshot.orderNo,
    other_order_no_1: snapshot.otherOrderNo1,
    other_order_no_2: snapshot.otherOrderNo2,
  };
  const identifiers: InvoiceOrderIdentifierSnapshot[] = [];

  for (const value of values) {
    if (!value || typeof value !== "object") continue;
    const item = value as { type?: unknown; value?: unknown; fieldName?: unknown };
    const type = normalizeInvoiceOrderIdentifierType(item.type);
    const identifierValue = normalizeInvoiceOrderIdentifier(item.value);
    if (!type || !identifierValue) continue;
    identifiers.push({
      type,
      value: identifierValue,
      fieldName: normalizeInvoiceOrderIdentifier(item.fieldName)
        || configuredFieldNames[type]
        || fallbackIdentifierFieldNames[type],
    });
  }
  return identifiers;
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

  const orderNoValue = snapshot.orderNo
    ? normalizeInvoiceOrderIdentifier(rawData[snapshot.orderNo])
    : "";
  add("order_no", "", orderNoValue || input.billNo);
  if (snapshot.otherOrderNo1) add("other_order_no_1", snapshot.otherOrderNo1);
  if (snapshot.otherOrderNo2) add("other_order_no_2", snapshot.otherOrderNo2);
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
    orderNo: values.get("order_no") || null,
    otherOrderNo1: values.get("other_order_no_1") || null,
    otherOrderNo2: values.get("other_order_no_2") || null,
  };
}

export function normalizeInvoiceOrderInputs(values: unknown[]) {
  return Array.from(new Set(values
    .map(normalizeInvoiceOrderIdentifier)
    .filter((value) => value.length > 0 && value.length <= 100)));
}
