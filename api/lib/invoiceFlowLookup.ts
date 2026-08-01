export function getMonthDateRange(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  const nextMonth = new Date(Date.UTC(year, monthNumber, 1));
  const pad = (value: number) => String(value).padStart(2, "0");

  return {
    start: `${year}-${pad(monthNumber)}-01`,
    end: `${nextMonth.getUTCFullYear()}-${pad(nextMonth.getUTCMonth() + 1)}-01`,
  };
}

export function toLiteralLikePattern(keyword: string) {
  const escaped = keyword.replace(/[=%_]/g, (character) => `=${character}`);
  return `%${escaped}%`;
}
