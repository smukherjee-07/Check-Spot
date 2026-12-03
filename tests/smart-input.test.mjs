import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDuration } from '../src/features/smart-input/parser/durationParser.ts';
import { parseSmartInput } from '../src/features/smart-input/recognitionService.ts';

const reference = new Date(2026, 11, 2, 10, 0, 0, 0);
const atLocal = (year, month, day, hour = 0, minute = 0) => new Date(year, month - 1, day, hour, minute, 0, 0).getTime();
const parsed = (value, ref = reference) => parseSmartInput(value, ref);

test('parses relative minute, hour, day, compound, abbreviation, and typo durations as reminders', () => {
  for (const phrase of ['10 minutes', '10 mins', '10 min', '10 minut']) {
    const result = parsed(`Get ready in ${phrase}`);
    assert.equal(result.title, 'Get ready');
    assert.equal(result.remindAt, reference.getTime() + 10 * 60_000);
    assert.equal(result.dueAt, null);
    assert.equal(result.intent, 'reminder');
  }
  assert.equal(parsed('Get ready after 10 minutes').remindAt, reference.getTime() + 10 * 60_000);
  assert.equal(parsed('Get ready in 1 hr').remindAt, reference.getTime() + 3_600_000);
  assert.equal(parsed('Get ready in 2 hrs').remindAt, reference.getTime() + 2 * 3_600_000);
  assert.equal(parsed('Submit assignment in 2 hours').remindAt, reference.getTime() + 2 * 3_600_000);
  assert.equal(parsed('Study in 1 day').remindAt, atLocal(2026, 12, 3, 10));
  const compound = parsed('Complete project in 1 day and 3 hours');
  assert.equal(compound.title, 'Complete project');
  assert.equal(compound.remindAt, atLocal(2026, 12, 3, 13));
  assert.match(compound.relativeDuration, /1 day and 3 hours/);
});

test('uses local calendar time for named dates and supports the documented time forms', () => {
  const tomorrow = parsed('Wake up tomorrow at 8 AM');
  assert.equal(tomorrow.candidateAt, atLocal(2026, 12, 3, 8));
  assert.equal(tomorrow.intent, 'ambiguous');
  assert.equal(tomorrow.suggestedTitle, 'Wake up');
  assert.ok(tomorrow.ambiguity);

  assert.equal(parsed('Study tonight at 9').candidateAt, atLocal(2026, 12, 2, 21));
  assert.equal(parsed('Study next Monday at 6 PM').candidateAt, atLocal(2026, 12, 7, 18));
  const date = parsed('Pay fees by 12 December');
  assert.equal(date.suggestedTitle, 'Pay fees');
  assert.equal(date.dueAt, atLocal(2026, 12, 12));
  assert.equal(date.dateOnly, true);
  const rolledYear = parsed('Pay fees by 12 November');
  assert.equal(rolledYear.dueAt, null);
  assert.match(rolledYear.ambiguity, /Confirm the year/);
  assert.equal(parsed('Complete the report by Friday').dueAt, atLocal(2026, 12, 4));
  assert.equal(parsed('Finish assignment by 5:30 PM').dueAt, atLocal(2026, 12, 2, 17, 30));
  assert.equal(parsed('Finish assignment by 5.30 PM').dueAt, atLocal(2026, 12, 2, 17, 30));
  assert.equal(parsed('Complete the report by 17:30').dueAt, atLocal(2026, 12, 2, 17, 30));
  assert.equal(parsed('Meeting next Monday at 4 PM').candidateAt, atLocal(2026, 12, 7, 16));
  const newYear = parsed('Wake up tomorrow at 6 AM', new Date(2026, 11, 31, 10, 0, 0));
  assert.equal(newYear.candidateAt, atLocal(2027, 1, 1, 6));
  assert.equal(newYear.ambiguity, 'Choose whether this date or time is a due date or a reminder.');
  const leapDay = parsed('Pay by 29 February 2028', new Date(2028, 1, 28, 10, 0, 0));
  assert.equal(leapDay.dueAt, atLocal(2028, 2, 29));
});

test('keeps due dates and reminders distinct, including reminder offsets before a due time', () => {
  const relative = parsed('Get ready in 10 minutes');
  assert.equal(relative.dueAt, null);
  assert.equal(relative.remindAt, reference.getTime() + 10 * 60_000);

  const due = parsed('Finish assignment by 5:30 PM');
  assert.equal(due.dueAt, atLocal(2026, 12, 2, 17, 30));
  assert.equal(due.remindAt, null);

  const reminder = parsed('Remind me at 5 PM');
  assert.equal(reminder.title, 'Reminder');
  assert.equal(reminder.remindAt, atLocal(2026, 12, 2, 17));
  assert.equal(reminder.dueAt, null);

  const combined = parsed('Finish assignment by 5:30 PM, remind me 15 minutes before');
  assert.equal(combined.title, 'Finish assignment');
  assert.equal(combined.dueAt, atLocal(2026, 12, 2, 17, 30));
  assert.equal(combined.remindAt, atLocal(2026, 12, 2, 17, 15));
  assert.equal(combined.intent, 'due');
  assert.match(combined.interpretation, /reminder before it/);

  const lateOffset = parsed('Finish assignment by 5:30 PM, remind me 15 minutes before', new Date(2026, 11, 2, 17, 20, 0));
  assert.equal(lateOffset.dueAt, atLocal(2026, 12, 2, 17, 30));
  assert.equal(lateOffset.remindAt, atLocal(2026, 12, 2, 17, 15));
  assert.match(lateOffset.ambiguity, /reminder time is already in the past/);
});

test('preserves ambiguous or invalid wording and flags past times rather than silently scheduling them', () => {
  const bareHour = parsed('Call mom at 6');
  assert.equal(bareHour.title, 'Call mom at 6');
  assert.equal(bareHour.dueAt, null);
  assert.equal(bareHour.remindAt, null);
  assert.match(bareHour.ambiguity, /AM or PM/);

  const dayPart = parsed('Study tomorrow morning');
  assert.equal(dayPart.title, 'Study tomorrow morning');
  assert.match(dayPart.ambiguity, /exact time/);

  const pastRef = new Date(2026, 11, 2, 18, 0, 0, 0);
  const past = parsed('Remind me at 5 PM', pastRef);
  assert.equal(past.remindAt, null);
  assert.match(past.ambiguity, /already passed/);
  assert.equal(past.candidateAt, atLocal(2026, 12, 2, 17));

  const invalid = parsed('Pay fees by February 30');
  assert.equal(invalid.dueAt, null);
  assert.match(invalid.ambiguity, /does not exist/);
  assert.equal(invalid.title, 'Pay fees by February 30');
});

test('recognizes spoken and numeric hour-only due times for preview editing', () => {
  for (const phrase of ['sleep by twelve', 'sleep by 12']) {
    const result = parsed(phrase);
    assert.equal(result.needsPreview, true);
    assert.equal(result.suggestedTitle, 'sleep');
    assert.equal(result.candidateAt, atLocal(2026, 12, 2, 12));
    assert.equal(result.dueAt, null);
    assert.match(result.ambiguity, /AM or PM/);
  }
});

test('keeps date arithmetic on local calendar days across daylight-saving changes', () => {
  const previousTimezone = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    const beforeSpringChange = new Date(2026, 2, 7, 12, 0, 0, 0);
    const nextLocalDay = new Date(addDuration(beforeSpringChange, { days: 1, hours: 0, minutes: 0, milliseconds: 0 }));
    assert.equal(nextLocalDay.getFullYear(), 2026);
    assert.equal(nextLocalDay.getMonth(), 2);
    assert.equal(nextLocalDay.getDate(), 8);
    assert.equal(nextLocalDay.getHours(), 12);
    assert.equal(nextLocalDay.getTime() - beforeSpringChange.getTime(), 23 * 3_600_000);

    const nonexistent = parsed('Meeting by 2:30 AM on March 8, 2026', new Date(2026, 2, 7, 12));
    assert.equal(nonexistent.dueAt, null);
    assert.match(nonexistent.ambiguity, /local time does not exist/);
    const repeated = parsed('Meeting by 1:30 AM on November 1, 2026', new Date(2026, 9, 31, 12));
    assert.equal(repeated.dueAt, null);
    assert.match(repeated.ambiguity, /occurs twice/);
  } finally {
    if (previousTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = previousTimezone;
  }
});

test('ordinary task titles bypass preview and remain unchanged', () => {
  const result = parsed('Read the book');
  assert.equal(result.needsPreview, false);
  assert.equal(result.title, 'Read the book');
  assert.equal(result.dueAt, null);
  assert.equal(result.remindAt, null);
  const acronym = parsed('HR review');
  assert.equal(acronym.needsPreview, false);
  assert.equal(acronym.title, 'HR review');
});
