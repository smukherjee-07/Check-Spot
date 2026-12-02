const UNIT = '(?:minutes?|mins?|min|hours?|hrs?|hr|days?)';
const MULTI_DURATION = `\\d+\\s*${UNIT}(?:(?:\\s*(?:and|,)\\s*|\\s+)\\d+\\s*${UNIT})*`;
const RELATIVE_PATTERN = new RegExp(`\\b(?:in|after)\\s+(${MULTI_DURATION})\\b`, 'i');
const OFFSET_PATTERN = new RegExp(`\\bremind(?:\\s+me)?\\s+(${MULTI_DURATION})\\s+before\\b`, 'i');
const QUANTITY_PATTERN = new RegExp(`(\\d+)\\s*(${UNIT})`, 'gi');

export interface ParsedDuration {
  milliseconds: number;
  days: number;
  hours: number;
  minutes: number;
}

export interface DurationMatch extends ParsedDuration {
  index: number;
  text: string;
}

function durationParts(value: string): ParsedDuration | null {
  const quantities = [...value.matchAll(QUANTITY_PATTERN)];
  if (!quantities.length) return null;
  let days = 0;
  let hours = 0;
  let minutes = 0;
  for (const quantity of quantities) {
    const amount = Number(quantity[1]);
    const unit = quantity[2].toLowerCase();
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 365_000) return null;
    if (unit.startsWith('day')) days += amount;
    else if (unit.startsWith('h')) hours += amount;
    else minutes += amount;
  }
  if (days > 365_000 || hours > 365_000 * 24 || minutes > 365_000 * 60) return null;
  return { days, hours, minutes, milliseconds: ((hours * 60 + minutes) * 60_000) };
}

export function parseRelativeDuration(text: string): DurationMatch | null {
  const match = RELATIVE_PATTERN.exec(text);
  if (!match || match.index === undefined) return null;
  const parts = durationParts(match[1]);
  return parts ? { ...parts, index: match.index, text: match[0] } : null;
}

export function parseReminderOffset(text: string): DurationMatch | null {
  const match = OFFSET_PATTERN.exec(text);
  if (!match || match.index === undefined) return null;
  const parts = durationParts(match[1]);
  return parts ? { ...parts, index: match.index, text: match[0] } : null;
}

/** Calendar days move by local date, then clock units move by elapsed time. */
export function addDuration(reference: Date, duration: ParsedDuration): number {
  const date = new Date(reference.getTime());
  date.setDate(date.getDate() + duration.days);
  return date.getTime() + duration.milliseconds;
}

export function subtractDuration(timestamp: number, duration: ParsedDuration): number {
  const date = new Date(timestamp);
  date.setDate(date.getDate() - duration.days);
  return date.getTime() - duration.milliseconds;
}
