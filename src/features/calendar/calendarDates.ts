export interface CalendarDay {
  date: Date;
  key: string;
  inMonth: boolean;
}

export function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function calendarMonthDate(year: number, month: number, day = 1): Date {
  const date = new Date(0);
  date.setFullYear(year, month, day);
  date.setHours(0, 0, 0, 0);
  return date;
}

export function calendarMonthDays(year: number, month: number): CalendarDay[] {
  const first = calendarMonthDate(year, month);
  const last = calendarMonthDate(year, month + 1, 0);
  const start = calendarMonthDate(year, month, 1 - first.getDay());
  const count = Math.ceil((first.getDay() + last.getDate()) / 7) * 7;
  return Array.from({ length: count }, (_, index) => {
    const date = calendarMonthDate(start.getFullYear(), start.getMonth(), start.getDate() + index);
    return { date, key: localDateKey(date), inMonth: date.getMonth() === first.getMonth() };
  });
}

export function localDayTimestamp(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}
