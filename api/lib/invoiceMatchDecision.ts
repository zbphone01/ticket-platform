export const MAX_RECOGNITION_ATTEMPTS = 288;

export function shouldWaitForRecognition(
  rows: ReadonlyArray<{ recognitionStatus: string }>,
  attemptCount: number,
) {
  return rows.length > 0
    && attemptCount < MAX_RECOGNITION_ATTEMPTS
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
