const fallbackDescriptionFieldName = "认账关键字";

function parseJsonObject(value: unknown): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === "object" && !Buffer.isBuffer(value)) {
    return value as Record<string, unknown>;
  }
  try {
    const parsed = JSON.parse(Buffer.isBuffer(value) ? value.toString("utf8") : String(value));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

function normalizeFieldName(value: unknown) {
  const fieldName = String(value ?? "").trim();
  return fieldName.length > 0 && fieldName.length <= 100 ? fieldName : "";
}

export function resolveInvoiceOrderDescriptionFieldName(input: {
  description: unknown;
  keywordField?: unknown;
  rawData?: unknown;
}) {
  const keywordField = normalizeFieldName(input.keywordField);
  if (keywordField) return keywordField;

  const description = String(input.description ?? "");
  const matchingFields = Array.from(new Set(
    Object.entries(parseJsonObject(input.rawData))
      .filter(([, value]) => String(value ?? "") === description)
      .map(([fieldName]) => normalizeFieldName(fieldName))
      .filter(Boolean),
  ));
  return matchingFields.length === 1 ? matchingFields[0] : fallbackDescriptionFieldName;
}

export function displayInvoiceOrderDescriptionFieldName(value: unknown) {
  return normalizeFieldName(value) || fallbackDescriptionFieldName;
}
