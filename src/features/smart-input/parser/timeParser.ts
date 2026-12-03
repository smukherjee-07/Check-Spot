import type { DateMatch } from './dateParser.ts';

export type TimeIntent = 'none' | 'due' | 'reminder' | 'both' | 'ambiguous';

export interface TimeInterpretation {
  intent: TimeIntent;
  dueAt: number | null;
  remindAt: number | null;
  candidateAt: number | null;
  ambiguity: string | null;
  dateOnly: boolean;
}

const TIME_WITH_MERIDIEM = /\b(?:at|by)\s+(\d{1,2})(?::|\.)(\d{2})\s*(am|pm)\b|\b(?:at|by)\s+(\d{1,2})\s*(am|pm)\b|\b(\d{1,2})(?::|\.)(\d{2})\s*(am|pm)\b/i;
const TIME_WITHOUT_MERIDIEM = /\bat\s+(\d{1,2})(?:(:|\.)(\d{2}))?\b|\b(?:by\s+)?(\d{1,2})(:|\.)(\d{2})\b/i;

export function explicitTimeIsAmbiguous(text: string): boolean {
  if (/\b(?:tonight|noon|midnight)\b/i.test(text)) return false;
  const explicit = TIME_WITHOUT_MERIDIEM.exec(text)
    ?? /\b(?:at|by)\s+(1[0-2]|[1-9])(?!\s*(?:am|pm|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?))\b/i.exec(text);
  if (!explicit) return false;
  if (TIME_WITH_MERIDIEM.test(text)) return false;
  const hour = Number(explicit[1] ?? explicit[4]);
  return hour >= 1 && hour <= 12;
}

export function resolveTimeIntent(
  match: DateMatch,
  intent: 'due' | 'reminder' | 'ambiguous',
  reference: Date,
  source: string,
): TimeInterpretation {
  let candidateAt = match.localTimeIssue === 'nonexistent' ? null : match.timestamp;
  const ambiguity: string[] = [];

  if (match.localTimeIssue === 'nonexistent') {
    ambiguity.push('That local time does not exist because the clocks change. Choose another time.');
  } else if (match.localTimeIssue === 'ambiguous') {
    ambiguity.push('That local time occurs twice because the clocks change. Review the selected time before saving.');
  }

  if (explicitTimeIsAmbiguous(source)) {
    ambiguity.push('The time does not say AM or PM. Confirm the time or edit it before saving.');
  }
  const hasClockValue = /\b(?:at\s+)?\d{1,2}(?:(?::|\.)\d{2})?\s*(?:am|pm)?\b/i.test(source);
  if (/\b(?:morning|afternoon|evening|tonight)\b/i.test(source) && !hasClockValue) {
    ambiguity.push('The day part does not give an exact time. Choose an exact time before saving.');
  }

  const dateWasSpecified = match.hasExplicitCalendar;
  if (match.localTimeIssue !== 'nonexistent' && !dateWasSpecified && match.hasSpecificTime) {
    const parsed = new Date(match.timestamp);
    const localToday = new Date(reference.getTime());
    localToday.setHours(parsed.getHours(), parsed.getMinutes(), parsed.getSeconds(), parsed.getMilliseconds());
    candidateAt = localToday.getTime();
    if (candidateAt <= reference.getTime()) {
      ambiguity.push('This time has already passed today. Choose a later date or time.');
    }
  }
  if (match.localTimeIssue !== 'nonexistent' && match.hasSpecificTime && /\b(?:today|tonight)\b/i.test(source)) {
    const parsed = new Date(match.timestamp);
    const localToday = new Date(reference.getTime());
    localToday.setHours(parsed.getHours(), parsed.getMinutes(), parsed.getSeconds(), parsed.getMilliseconds());
    candidateAt = localToday.getTime();
    if (candidateAt <= reference.getTime()) {
      ambiguity.push('This time has already passed today. Choose a later date or time.');
    }
  }
  const candidateDay = new Date(match.timestamp);
  candidateDay.setHours(0, 0, 0, 0);
  const today = new Date(reference.getTime());
  today.setHours(0, 0, 0, 0);
  if (candidateDay.getTime() < today.getTime() && ( /\byesterday\b|\blast\s+\w+\b/i.test(source) || /\b\d{4}\b/.test(source))) {
    ambiguity.push('This date is in the past. Choose a future date or keep the original wording.');
  }
  if (match.nextYearDueToForwardDate) {
    ambiguity.push('This date falls in a later year. Confirm the year before saving.');
  }

  if (ambiguity.length) {
    return { intent: 'ambiguous', dueAt: null, remindAt: null, candidateAt, ambiguity: ambiguity.join(' '), dateOnly: match.dateOnly };
  }
  if (intent === 'ambiguous') {
    return { intent, dueAt: null, remindAt: null, candidateAt, ambiguity: 'Choose whether this date or time is a due date or a reminder.', dateOnly: match.dateOnly };
  }
  return {
    intent,
    dueAt: intent === 'due' ? candidateAt : null,
    remindAt: intent === 'reminder' ? candidateAt : null,
    candidateAt,
    ambiguity: null,
    dateOnly: match.dateOnly,
  };
}
