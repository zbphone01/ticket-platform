import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "./ui/button";

const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

function formatDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function ArrivalDatePicker({ className }: { className: string }) {
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const yearSelect = useRef<HTMLSelectElement>(null);
  const [selected, setSelected] = useState<Date>();
  const [month, setMonth] = useState(() => new Date());
  const [open, setOpen] = useState(false);
  const today = new Date();
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const firstYear = today.getFullYear() - 100;
  const lastYear = today.getFullYear() + 10;
  const firstWeekday = new Date(year, monthIndex, 1).getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const value = selected ? formatDate(selected) : "";
  const todayValue = formatDate(today);

  useEffect(() => {
    if (open) yearSelect.current?.focus();
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  function selectDate(date?: Date) {
    setSelected(date);
    close();
  }

  return (
    <div
      className="arrival-date-picker"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={event => {
        if (open && event.key === "Escape") {
          event.preventDefault();
          close();
        }
      }}
    >
      <input type="hidden" name="arrivalDate" value={value} />
      <Button
        ref={trigger}
        id="arrivalDate"
        type="button"
        variant="outline"
        className={`${className} arrival-date-trigger`}
        aria-label={value ? `到账日期，${value}` : "到账日期，请选择日期"}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          if (!open) setMonth(selected ?? new Date());
          setOpen(!open);
        }}
      >
        <span className={value ? undefined : "arrival-date-placeholder"}>{value || "请选择日期"}</span>
        <CalendarDays aria-hidden="true" />
      </Button>
      {open && (
        <div id={panelId} className="arrival-date-panel" role="group" aria-label="选择到账日期">
          <div className="arrival-date-navigation">
            <Button type="button" variant="ghost" size="icon" aria-label="上个月"
              disabled={year === firstYear && monthIndex === 0}
              onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}>
              <ChevronLeft aria-hidden="true" />
            </Button>
            <div className="arrival-date-selects">
              <select ref={yearSelect} aria-label="年份" value={year}
                onChange={event => setMonth(new Date(Number(event.target.value), monthIndex, 1))}>
                {Array.from({ length: lastYear - firstYear + 1 }, (_, index) => firstYear + index).map(option => (
                  <option key={option} value={option}>{option}年</option>
                ))}
              </select>
              <select aria-label="月份" value={monthIndex}
                onChange={event => setMonth(new Date(year, Number(event.target.value), 1))}>
                {Array.from({ length: 12 }, (_, index) => (
                  <option key={index} value={index}>{index + 1}月</option>
                ))}
              </select>
            </div>
            <Button type="button" variant="ghost" size="icon" aria-label="下个月"
              disabled={year === lastYear && monthIndex === 11}
              onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}>
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
          <div className="arrival-date-grid">
            {weekdays.map(day => <span key={day} className="arrival-date-weekday">{day}</span>)}
            {Array.from({ length: firstWeekday }, (_, index) => <span key={`empty-${index}`} aria-hidden="true" />)}
            {Array.from({ length: daysInMonth }, (_, index) => {
              const day = index + 1;
              const date = new Date(year, monthIndex, day);
              const dateValue = formatDate(date);
              return (
                <button key={day} type="button" className="arrival-date-day"
                  aria-label={`${year}年${monthIndex + 1}月${day}日`}
                  aria-pressed={dateValue === value}
                  aria-current={dateValue === todayValue ? "date" : undefined}
                  onClick={() => selectDate(date)}>
                  {day}
                </button>
              );
            })}
          </div>
          <div className="arrival-date-actions">
            <Button type="button" variant="ghost" size="sm" onClick={() => selectDate(today)}>今天</Button>
            <Button type="button" variant="ghost" size="sm" disabled={!value} onClick={() => selectDate()}>清空</Button>
          </div>
        </div>
      )}
    </div>
  );
}
