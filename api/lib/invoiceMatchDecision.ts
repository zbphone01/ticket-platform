export function shouldWaitForRecognition(
  rows: ReadonlyArray<{ recognitionStatus: string }>,
) {
  return rows.length > 0
    && rows.some((row) => row.recognitionStatus !== "recognized");
}

export function shouldRequireFlowConfirmation(
  lookupMode: "exact" | "fuzzy",
  matchedCount: number,
  _eligibleCount: number,
  hasSelectedFlow: boolean,
) {
  if (lookupMode === "fuzzy") {
    return !hasSelectedFlow && matchedCount > 0;
  }
  return matchedCount > 1;
}
