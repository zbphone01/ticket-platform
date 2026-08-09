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

const currentIdentifierTypes: InvoiceOrderIdentifierType[] = [
  "order_no",
  "other_order_no_1",
  "other_order_no_2",
];

const legacyIdentifierTypes = [
  "primary_order",
  "financial_flow",
  "business_flow",
  "merchant_order",
] as const;

type LegacyInvoiceOrderIdentifierType = typeof legacyIdentifierTypes[number];

const fallbackLegacyIdentifierFieldNames: Record<LegacyInvoiceOrderIdentifierType, string> = {
  primary_order: "主订单号",
  financial_flow: "财务流水号",
  business_flow: "业务流水号",
  merchant_order: "商户订单号",
};

function isLegacyInvoiceOrderIdentifierType(value: string): value is LegacyInvoiceOrderIdentifierType {
  return legacyIdentifierTypes.includes(value as LegacyInvoiceOrderIdentifierType);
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
  const configuredLegacyFieldNames: Record<LegacyInvoiceOrderIdentifierType, string> = {
    primary_order: snapshot.orderNo,
    financial_flow: snapshot.otherOrderNo1,
    business_flow: snapshot.otherOrderNo2,
    merchant_order: "",
  };
  const normalizedValues = values.flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const item = value as { type?: unknown; value?: unknown; fieldName?: unknown };
    const type = String(item.type || "");
    const identifierValue = normalizeInvoiceOrderIdentifier(item.value);
    if ((!isInvoiceOrderIdentifierType(type) && !isLegacyInvoiceOrderIdentifierType(type)) || !identifierValue) {
      return [];
    }
    const fieldName = normalizeInvoiceOrderIdentifier(item.fieldName)
      || (isInvoiceOrderIdentifierType(type)
        ? configuredFieldNames[type] || fallbackIdentifierFieldNames[type]
        : configuredLegacyFieldNames[type] || fallbackLegacyIdentifierFieldNames[type]);
    return [{ type, value: identifierValue, fieldName }];
  });
  const hasLegacyValues = normalizedValues.some((item) => isLegacyInvoiceOrderIdentifierType(item.type));
  const orderedValues = hasLegacyValues
    ? legacyIdentifierTypes.flatMap((type) => normalizedValues.filter((item) => item.type === type))
    : normalizedValues;
  const identifiers: InvoiceOrderIdentifierSnapshot[] = [];
  const seenValues = new Set<string>();
  const seenTypes = new Set<InvoiceOrderIdentifierType>();

  for (const item of orderedValues) {
    if (seenValues.has(item.value)) continue;
    const type = hasLegacyValues
      ? currentIdentifierTypes[identifiers.length]
      : isInvoiceOrderIdentifierType(item.type) ? item.type : null;
    if (!type || seenTypes.has(type)) continue;
    identifiers.push({
      type,
      value: item.value,
      fieldName: item.fieldName,
    });
    seenValues.add(item.value);
    seenTypes.add(type);
    if (identifiers.length === currentIdentifierTypes.length) break;
  }
  return identifiers;
}

export function normalizeInvoiceOrderInputs(values: unknown[]) {
  return Array.from(new Set(values
    .map(normalizeInvoiceOrderIdentifier)
    .filter((value) => value.length > 0 && value.length <= 100)));
}
