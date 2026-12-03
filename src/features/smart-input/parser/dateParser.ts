import * as chrono from 'chrono-node';

export interface DateMatch {
  timestamp: number;
  index: number;
  text: string;
  hasSpecificTime: boolean;
  dateOnly: boolean;
  hasExplicitCalendar: boolean;
  nextYearDueToForwardDate: boolean;
  localTimeIssue: 'nonexistent' | 'ambiguous' | null;
}

const CALENDAR_WORDS = /\b(?:today|tomorrow|tonight|yesterday|next\s+(?:mon|tue|wed|thu|fri|sat|sun)\w*|this\s+(?:mon|tue|wed|thu|fri|sat|sun)\w*|(?:mon|tue|wed|thu|fri|sat|sun)\w*|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|\d{4}-\d{1,2}-\d{1,2})\b/i;
const EXPLICIT_CLOCK = /\bat\s+\d{1,2}(?:(?::|\.)\d{2})?\s*(?:am|pm)?\b|\bby\s+\d{1,2}(?:(?::|\.)\d{2}\s*(?:am|pm)?|\s*(?:am|pm))\b|\b\d{1,2}(?::|\.)\d{2}\s*(?:am|pm)?\b|\b\d{1,2}\s*(?:am|pm)\b/i;

export function hasExplicitClock(text: string): boolean {
  return EXPLICIT_CLOCK.test(text);
}

export function hasExplicitCalendar(text: string): boolean {
  return CALENDAR_WORDS.test(text);
}

export function parseDateExpression(text: string, reference: Date): DateMatch | null {
  const match = chrono.parse(text, reference, { forwardDate: true })[0];
  if (!match || match.index === undefined) {
    const hourOnly = /\b(?:at|by)\s+(1[0-2]|[1-9])\b/i.exec(text);
    if (!hourOnly || hourOnly.index === undefined) return null;
    const remainder = text.slice(hourOnly.index + hourOnly[0].length);
    if (/^\s*(?:am|pm|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|\d{4})\b/i.test(remainder)) return null;
    const date = new Date(reference.getTime());
    date.setHours(Number(hourOnly[1]), 0, 0, 0);
    return {
      timestamp: date.getTime(),
      index: hourOnly.index,
      text: hourOnly[0],
      hasSpecificTime: true,
      dateOnly: false,
      hasExplicitCalendar: false,
      nextYearDueToForwardDate: false,
      localTimeIssue: null,
    };
  }
  const date = match.start.date();
  if (!Number.isFinite(date.getTime())) return null;
  const hasSpecificTime = hasExplicitClock(match.text) || /\b(?:noon|midnight)\b/i.test(match.text);
  if (!hasSpecificTime) date.setHours(0, 0, 0, 0);
  const hasCalendar = hasExplicitCalendar(match.text) || /\b(?:today|tomorrow|tonight|next|this)\b/i.test(text);
  const explicitYear = /\b\d{4}\b/.test(match.text);
  const explicitMonthDay = /\b(?:\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\s+\d{1,2})\b/i.test(match.text);
  let localTimeIssue: DateMatch['localTimeIssue'] = null;
  const requestedHour = match.start.get('hour');
  const requestedMinute = match.start.get('minute');
  if (hasSpecificTime && requestedHour !== null && requestedMinute !== null) {
    if (date.getHours() !== requestedHour || date.getMinutes() !== requestedMinute) {
      localTimeIssue = 'nonexistent';
    } else {
      for (let offset = -180; offset <= 180; offset += 15) {
        if (offset === 0) continue;
        const alternate = new Date(date.getTime() + offset * 60_000);
        if (alternate.getFullYear() === date.getFullYear()
          && alternate.getMonth() === date.getMonth()
          && alternate.getDate() === date.getDate()
          && alternate.getHours() === requestedHour
          && alternate.getMinutes() === requestedMinute) {
          localTimeIssue = 'ambiguous';
          break;
        }
      }
    }
  }
  return {
    timestamp: date.getTime(),
    index: match.index,
    text: match.text,
    hasSpecificTime,
    dateOnly: !hasSpecificTime,
    hasExplicitCalendar: hasCalendar,
    nextYearDueToForwardDate: explicitMonthDay && !explicitYear && date.getFullYear() > reference.getFullYear(),
    localTimeIssue,
  };
}

export function isInvalidCalendarDate(text: string): boolean {
  const months: Record<string, number> = {
    jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2,
    apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6,
    aug: 7, august: 7, sep: 8, september: 8, oct: 9, october: 9,
    nov: 10, november: 10, dec: 11, december: 11,
  };
  const monthFirst = /\b(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sep|october|oct|november|nov|december|dec)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/i;
  const dayFirst = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sep|october|oct|november|nov|december|dec)(?:,?\s+(\d{4}))?\b/i;
  const first = monthFirst.exec(text);
  const second = first ? null : dayFirst.exec(text);
  if (!first && !second) return false;
  const monthName = (first?.[1] ?? second?.[2] ?? '').toLowerCase();
  const day = Number(first?.[2] ?? second?.[1]);
  const year = Number(first?.[3] ?? second?.[3] ?? 2024);
  const month = months[monthName.slice(0, 3)] ?? months[monthName];
  return new Date(year, month, day).getFullYear() !== year
    || new Date(year, month, day).getMonth() !== month
    || new Date(year, month, day).getDate() !== day;
}
