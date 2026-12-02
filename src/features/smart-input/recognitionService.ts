import { addDuration, parseRelativeDuration, parseReminderOffset, subtractDuration, type DurationMatch } from './parser/durationParser.ts';
import { isInvalidCalendarDate, parseDateExpression } from './parser/dateParser.ts';
import { normalizeSmartInput } from './parser/normalizer.ts';
import { resolveTimeIntent, type TimeIntent } from './parser/timeParser.ts';

export interface SmartInputRecognition {
  source: string;
  title: string;
  suggestedTitle: string;
  dueAt: number | null;
  remindAt: number | null;
  candidateAt: number | null;
  intent: TimeIntent;
  ambiguity: string | null;
  interpretation: string;
  recognizedText: string | null;
  relativeDuration: string | null;
  dateOnly: boolean;
  referenceAt: number;
  needsPreview: boolean;
}

function removeText(text: string, index: number, length: number): string {
  return `${text.slice(0, index)} ${text.slice(index + length)}`.replace(/\s+/g, ' ').trim();
}

function cleanTitle(text: string): string {
  return text
    .replace(/^\s*(?:and|,|;)+\s*/i, '')
    .replace(/[,;]+\s*$/g, '')
    .replace(/\s+\b(?:at|by|on|in|after)\s*$/i, '')
    .replace(/^\s*remind\s+me(?:\s+to\b)?(?:\s+|$)/i, '')
    .replace(/^\s*(?:reminder|task)\s*$/i, '')
    .replace(/^[\s,;]+|[\s,;]+$/g, '')
    .trim();
}

function emptyRecognition(source: string, referenceAt: number): SmartInputRecognition {
  return {
    source,
    title: source.trim(),
    suggestedTitle: source.trim(),
    dueAt: null,
    remindAt: null,
    candidateAt: null,
    intent: 'none',
    ambiguity: null,
    interpretation: 'No date or time was recognized. This will be created as a regular task.',
    recognizedText: null,
    relativeDuration: null,
    dateOnly: false,
    referenceAt,
    needsPreview: false,
  };
}

function durationLabel(duration: DurationMatch): string {
  const parts: string[] = [];
  if (duration.days) parts.push(`${duration.days} ${duration.days === 1 ? 'day' : 'days'}`);
  if (duration.hours) parts.push(`${duration.hours} ${duration.hours === 1 ? 'hour' : 'hours'}`);
  if (duration.minutes) parts.push(`${duration.minutes} ${duration.minutes === 1 ? 'minute' : 'minutes'}`);
  return parts.join(' and ');
}

function intentFor(text: string, hasOffset: boolean): Exclude<TimeIntent, 'none' | 'both'> {
  if (hasOffset || /\b(?:by|due|deadline)\b/i.test(text)) return 'due';
  if (/\bremind(?:\s+me)?\b/i.test(text)) return 'reminder';
  return 'ambiguous';
}

export function parseSmartInput(input: string, reference = new Date()): SmartInputRecognition {
  const source = input.trim();
  const referenceAt = reference.getTime();
  if (!source) return emptyRecognition(source, referenceAt);
  const normalized = normalizeSmartInput(source);

  const offset = parseReminderOffset(normalized);
  const withoutOffset = offset ? removeText(normalized, offset.index, offset.text.length) : normalized;
  const relative = offset ? null : parseRelativeDuration(normalized);
  if (relative) {
    const title = cleanTitle(removeText(normalized, relative.index, relative.text.length));
    const remindAt = addDuration(reference, relative);
    const label = durationLabel(relative);
    return {
      source,
      title: title || 'Reminder',
      suggestedTitle: title || 'Reminder',
      dueAt: null,
      remindAt,
      candidateAt: remindAt,
      intent: 'reminder',
      ambiguity: null,
      interpretation: `A relative duration is treated as a reminder in ${label}.`,
      recognizedText: relative.text,
      relativeDuration: label,
      dateOnly: false,
      referenceAt,
      needsPreview: true,
    };
  }

  const dateMatch = parseDateExpression(withoutOffset, reference);
  if (!dateMatch) {
    const dateLike = Boolean(offset) || isInvalidCalendarDate(normalized)
      || /\b(?:today|tomorrow|tonight|yesterday|next\s+\w+|this\s+\w+|\w+day|remind(?:\s+me)?\s+(?:at|on)|(?:at|by)\s+\d{1,2})\b/i.test(normalized);
    if (!dateLike) return emptyRecognition(source, referenceAt);
    return {
      ...emptyRecognition(source, referenceAt),
      title: source,
      suggestedTitle: source,
      intent: 'ambiguous',
      ambiguity: isInvalidCalendarDate(normalized)
        ? 'That calendar date does not exist. Correct it or keep the original text in the task title.'
        : offset
          ? 'A reminder offset needs a due date or time. Add one, or remove the offset.'
          : 'The date or time could not be read safely. Keep the original text or correct it manually.',
      interpretation: 'No date or time will be saved until you correct or confirm it.',
      recognizedText: null,
      needsPreview: true,
    };
  }

  const intent = intentFor(normalized, Boolean(offset));
  const interpretation = resolveTimeIntent(dateMatch, intent, reference, normalized);
  const dueCandidateAt = interpretation.candidateAt;
  const reminderCandidateAt = offset && dueCandidateAt !== null
    ? subtractDuration(dueCandidateAt, offset)
    : dueCandidateAt;
  const dateIntent: TimeIntent = interpretation.intent;
  const dueAt = dateIntent === 'due' ? dueCandidateAt : null;
  const remindAt = dateIntent === 'reminder'
    ? dueCandidateAt
    : offset && reminderCandidateAt !== null && !interpretation.ambiguity ? reminderCandidateAt : null;
  const titleSource = removeText(withoutOffset, dateMatch.index, dateMatch.text.length);
  const suggestedTitle = cleanTitle(titleSource) || (/\bremind(?:\s+me)?\b/i.test(normalized) ? 'Reminder' : source);
  const offsetReminderPassed = Boolean(offset)
    && interpretation.ambiguity === null
    && dueCandidateAt !== null
    && dueCandidateAt > referenceAt
    && reminderCandidateAt !== null
    && reminderCandidateAt <= referenceAt;
  const ambiguity = [
    interpretation.ambiguity,
    offsetReminderPassed ? 'The reminder time is already in the past. Review both times before saving.' : null,
  ].filter(Boolean).join(' ') || null;
  const unresolved = Boolean(ambiguity) || dateIntent === 'ambiguous';
  const showOffsetCorrection = offsetReminderPassed;
  const preservedTitle = unresolved ? source : suggestedTitle;

  return {
    source,
    title: preservedTitle,
    suggestedTitle,
    dueAt: unresolved && !showOffsetCorrection ? null : dueAt,
    remindAt: unresolved && !showOffsetCorrection ? null : showOffsetCorrection ? reminderCandidateAt : remindAt,
    candidateAt: dueCandidateAt,
    intent: unresolved ? 'ambiguous' : dateIntent,
    ambiguity: ambiguity ?? (dateIntent === 'ambiguous' ? 'Choose whether this date or time is a due date or a reminder.' : null),
    interpretation: unresolved
      ? 'Review the original wording and choose an interpretation before saving.'
      : dateIntent === 'due'
        ? offset ? 'The date is treated as a due date, with a reminder before it.' : 'The wording marks this as a due date.'
        : dateIntent === 'reminder'
          ? 'The wording marks this as a reminder.'
          : 'Review the due date and reminder interpretation.',
    recognizedText: `${dateMatch.text}${offset ? `, ${offset.text}` : ''}`,
    relativeDuration: offset ? durationLabel(offset) : null,
    dateOnly: dateMatch.dateOnly,
    referenceAt,
    needsPreview: true,
  };
}
