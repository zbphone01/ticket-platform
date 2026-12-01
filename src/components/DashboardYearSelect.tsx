import { CalendarDays, ChevronDown } from "lucide-react";

export const currentYear = Number(new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
}).format(new Date()));
const availableYears = Array.from({ length: 5 }, (_, index) => currentYear - index);

export function getDashboardYear(params: URLSearchParams) {
  const year = Number(params.get("year"));
  return availableYears.includes(year) ? year : currentYear;
}

type Props = {
  selectedYear: number;
  onYearChange: (year: string) => void;
};

export function DashboardYearSelect({ selectedYear, onYearChange }: Props) {
  return (
    <label className="dashboard-year-select-label">
      <CalendarDays className="ui-size-3-5-text-sky-600" aria-hidden="true" />
      <span className="ui-font-medium">统计年度</span>
      <span className="ui-relative">
        <select
          className="dashboard-year-select-select"
          value={selectedYear}
          onChange={(event) => onYearChange(event.target.value)}
        >
          {availableYears.map((year) => (
            <option key={year} value={year}>{year} 年</option>
          ))}
        </select>
        <ChevronDown className="dashboard-year-select-chevron-down" aria-hidden="true" />
      </span>
    </label>
  );
}
