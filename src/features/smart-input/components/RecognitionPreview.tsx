import { useState, type FormEvent } from 'react';
import Sheet from '../../../components/Sheet';
import type { SmartInputRecognition } from '../recognitionService';

export interface SmartTaskTimes {
  dueAt: number | null;
  remindAt: number | null;
}

interface RecognitionPreviewProps {
  recognition: SmartInputRecognition;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (title: string, times: SmartTaskTimes) => Promise<void>;
}

function localInputValue(timestamp: number | null): string {
  if (timestamp === null) return '';
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function localDateValue(timestamp: number | null): string {
  if (timestamp === null) return '';
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function inputTimestamp(value: string, dateOnly = false): number | null {
  if (!value) return null;
  const [datePart, timePart] = value.split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  if (dateOnly) {
    const date = new Date(year, month - 1, day, 0, 0, 0, 0);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date.getTime() : null;
  }
  const [hour, minute] = timePart.split(':').map(Number);
  const date = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day
    || date.getHours() !== hour || date.getMinutes() !== minute) return null;
  for (let offset = -180; offset <= 180; offset += 15) {
    if (offset === 0) continue;
    const alternate = new Date(date.getTime() + offset * 60_000);
    if (alternate.getFullYear() === year && alternate.getMonth() === month - 1 && alternate.getDate() === day
      && alternate.getHours() === hour && alternate.getMinutes() === minute) return null;
  }
  return date.getTime();
}

function formatTime(timestamp: number | null): string {
  if (timestamp === null) return 'Not set';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(timestamp);
}

function formatDate(timestamp: number | null): string {
  if (timestamp === null) return 'Not set';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(timestamp);
}

export default function RecognitionPreview({ recognition, busy, onCancel, onConfirm }: RecognitionPreviewProps) {
  const [title, setTitle] = useState(recognition.title);
  const [titleEdited, setTitleEdited] = useState(false);
  const [useDue, setUseDue] = useState(recognition.dueAt !== null || (recognition.candidateAt !== null && /\b(?:by|due|deadline)\b/i.test(recognition.source)));
  const [useReminder, setUseReminder] = useState(recognition.remindAt !== null || (recognition.candidateAt !== null && /\bremind(?:\s+me)?\b/i.test(recognition.source)));
  const [dueValue, setDueValue] = useState(recognition.dateOnly
    ? localDateValue(recognition.dueAt ?? recognition.candidateAt)
    : localInputValue(recognition.dueAt ?? recognition.candidateAt));
  const [reminderValue, setReminderValue] = useState(localInputValue(recognition.remindAt ?? recognition.candidateAt));
  const [reviewed, setReviewed] = useState(!recognition.ambiguity);
  const [error, setError] = useState<string | null>(null);
  const dueAt = useDue ? inputTimestamp(dueValue, recognition.dateOnly) : null;
  const remindAt = useReminder ? inputTimestamp(reminderValue) : null;
  const finalTitle = !useDue && !useReminder && recognition.ambiguity && !titleEdited ? recognition.source : title;

  function changeIntent(kind: 'due' | 'reminder', enabled: boolean) {
    const nextDue = kind === 'due' ? enabled : useDue;
    const nextReminder = kind === 'reminder' ? enabled : useReminder;
    setUseDue(nextDue);
    setUseReminder(nextReminder);
    if (!titleEdited) setTitle(nextDue || nextReminder ? recognition.suggestedTitle : recognition.source);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!finalTitle.trim()) {
      setError('Enter a task title before creating it.');
      return;
    }
    if ((useDue && dueAt === null) || (useReminder && remindAt === null)) {
      setError('Enter a valid local date and time, or remove that time.');
      return;
    }
    if (!reviewed) {
      setError('Review the interpretation before creating this task.');
      return;
    }
    setError(null);
    try {
      await onConfirm(finalTitle.trim(), { dueAt, remindAt });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Task could not be created.');
    }
  }

  return (
    <Sheet title="Review task time" labelledBy="smart-preview-title" onClose={onCancel}>
      <h2 id="smart-preview-title">Review task</h2>
      <form className="smart-preview" onSubmit={(event) => void submit(event)}>
        <p className="smart-interpretation">{recognition.interpretation}</p>
        {recognition.ambiguity && <p className="hint warning" role="status">{recognition.ambiguity}</p>}
        <details className="smart-original"><summary>Original input</summary><p>{recognition.source}</p></details>
        {recognition.relativeDuration && <p className="smart-duration">Relative duration: {recognition.relativeDuration}</p>}

        <label htmlFor="smart-task-title">Task</label>
        <input id="smart-task-title" value={title} onChange={(event) => { setTitle(event.target.value); setTitleEdited(true); }} maxLength={200} autoFocus />

        <div className="smart-time-choice" role="group" aria-label="Time interpretation">
          <label className="smart-choice"><input type="checkbox" checked={useDue} onChange={(event) => changeIntent('due', event.target.checked)} /> Use as due date</label>
          <label className="smart-choice"><input type="checkbox" checked={useReminder} onChange={(event) => changeIntent('reminder', event.target.checked)} /> Use as reminder</label>
        </div>
        <label htmlFor="smart-due">{recognition.dateOnly ? 'Due date' : 'Due date and time'}</label>
        <input id="smart-due" type={recognition.dateOnly ? 'date' : 'datetime-local'} value={dueValue} disabled={!useDue} onChange={(event) => setDueValue(event.target.value)} />
        <p className="smart-time-summary">Due: {useDue ? recognition.dateOnly ? formatDate(dueAt) : formatTime(dueAt) : 'Not set'}</p>
        <label htmlFor="smart-reminder">Reminder date and time</label>
        <input id="smart-reminder" type="datetime-local" value={reminderValue} disabled={!useReminder} onChange={(event) => setReminderValue(event.target.value)} />
        <p className="smart-time-summary">Reminder: {useReminder ? formatTime(remindAt) : 'Not set'}</p>
        {recognition.ambiguity && <label className="smart-review-check"><input type="checkbox" checked={reviewed} onChange={(event) => setReviewed(event.target.checked)} /> I reviewed this interpretation</label>}
        {error && <p className="inline-error" role="alert">{error}</p>}
        <div className="sheet-actions"><button type="button" className="button" onClick={onCancel}>Cancel</button><button className="button primary" disabled={busy || !reviewed}>{busy ? 'Creating…' : 'Create task'}</button></div>
      </form>
    </Sheet>
  );
}
