export function collectInvoiceOrderPlatformProjectNames(
  resultIds: Array<number | null | undefined>,
  platformProjectNameByResult: ReadonlyMap<number, string | null | undefined>,
) {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const rawResultId of resultIds) {
    const resultId = Number(rawResultId || 0);
    if (!Number.isInteger(resultId) || resultId <= 0) continue;
    const name = String(platformProjectNameByResult.get(resultId) || "").trim();
    if (!name || seen.has(name)) continue;
    names.push(name);
    seen.add(name);
  }
  return names;
}
