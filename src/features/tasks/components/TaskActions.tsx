import { useCallback, useState, type FormEvent } from 'react';
import type { LegacyListRecord } from '../../../db/schema';
import Sheet from '../../../components/Sheet';
import { isLegacyRecurrence, type RecurrenceUnit, type TaskModel, type TaskUpdate } from '../taskTypes';
import { localDateTimeField, timestampFromLocalDateTimeField } from '../taskDateFields';

type SheetMode = 'menu' | 'edit' | 'due' | 'reminder' | 'repeat' | 'move';

interface TaskActionsProps {
  task: TaskModel | null;
  lists: LegacyListRecord[];
  onClose: () => void;
  onUpdate: (id: string, changes: TaskUpdate) => Promise<unknown>;
  onToggle: (id: string) => Promise<{ advanced: boolean }>;
  onDelete: (id: string) => Promise<unknown>;
  onNotify: (message: string) => void;
  onError: (message: string) => void;
}

const units: RecurrenceUnit[] = ['minute', 'hour', 'day', 'week', 'month'];
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const menu = [
  ['done', '✓', 'Done'], ['priority', '↑', 'Priority'], ['copy', '▣', 'Copy'],
  ['reminder', '♧', 'Reminder'], ['edit', '✎', 'Edit'], ['repeat', '↻', 'Repeat'],
  ['move', '↗', 'Move to'], ['due', '□', 'Due date'], ['delete', '×', 'Delete'],
] as const;

function dateField(timestamp: number | null, time: boolean): string {
  if (timestamp === null) return '';
  if (time) return localDateTimeField(timestamp);
  const date = new Date(timestamp);
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return time ? `${day}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}` : day;
}

function fieldTimestamp(value: string, time: boolean): number | null {
  if (!value) return null;
  const timestamp = new Date(time ? value : `${value}T00:00`).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const field = document.createElement('textarea');
  field.value = text;
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.append(field);
  field.select();
  const copied = document.execCommand('copy');
  field.remove();
  if (!copied) throw new Error('Copy is unavailable in this browser.');
}

export default function TaskActions({ task, lists, onClose, onUpdate, onToggle, onDelete, onNotify, onError }: TaskActionsProps) {
  const [mode, setMode] = useState<SheetMode>('menu');
  const [value, setValue] = useState('');
  const [repeatCount, setRepeatCount] = useState('1');
  const [repeatUnit, setRepeatUnit] = useState<RecurrenceUnit>('day');
  const [repeatDays, setRepeatDays] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const unknownRepeat = task?.recurrence != null && !isLegacyRecurrence(task.recurrence);

  const close = useCallback(() => {
    setFormError(null);
    onClose();
  }, [onClose]);

  if (!task) return null;
  const activeTask = task;

  async function perform(operation: () => Promise<unknown>, notice?: string) {
    if (busy) return;
    setBusy(true);
    setFormError(null);
    try {
      const result = await operation() as { advanced?: boolean } | undefined;
      if (result?.advanced) onNotify('Next occurrence scheduled.');
      else if (notice) onNotify(notice);
      close();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Task change could not be saved.';
      setFormError(message);
      onError(message);
    } finally {
      setBusy(false);
    }
  }

  function openDate(nextMode: 'due' | 'reminder') {
    setMode(nextMode);
    setValue(dateField(nextMode === 'due' ? activeTask.dueAt : activeTask.remindAt, nextMode === 'reminder'));
    setFormError(null);
  }

  function openRepeat() {
    const rule = isLegacyRecurrence(activeTask.recurrence) ? activeTask.recurrence : null;
    setRepeatCount(String(rule?.n ?? 1));
    setRepeatUnit(rule?.u ?? 'day');
    setRepeatDays(rule?.days ?? []);
    setFormError(null);
    setMode('repeat');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (mode === 'edit') {
      if (!value.trim()) {
        setFormError('A task title cannot be empty.');
        return;
      }
      await perform(() => onUpdate(activeTask.id, { title: value.trim() }), 'Task updated.');
    } else if (mode === 'due' || mode === 'reminder') {
      const timestamp = mode === 'reminder'
        ? timestampFromLocalDateTimeField(value, activeTask.remindAt)
        : fieldTimestamp(value, false);
      if (value && timestamp === null) {
        setFormError('Enter a valid date and time.');
        return;
      }
      await perform(() => onUpdate(activeTask.id, mode === 'due' ? { dueAt: timestamp } : { remindAt: timestamp }), 'Date saved.');
    } else if (mode === 'repeat') {
      const count = Math.max(1, Math.min(999, Number.parseInt(repeatCount, 10) || 1));
      if (unknownRepeat && !window.confirm('This saved repeat rule is not recognized. Replace it with this new rule?')) return;
      const now = Date.now();
      const start = new Date(now);
      start.setHours(0, 0, 0, 0);
      const changes: TaskUpdate = {
        recurrence: { n: count, u: repeatUnit, days: repeatUnit === 'week' ? repeatDays : [] },
      };
      if ((repeatUnit === 'minute' || repeatUnit === 'hour') && activeTask.remindAt === null) {
        changes.remindAt = now + count * (repeatUnit === 'hour' ? 3_600_000 : 60_000);
      } else if (activeTask.remindAt === null && activeTask.dueAt === null) {
        changes.dueAt = start.getTime();
      }
      await perform(() => onUpdate(activeTask.id, changes), 'Repeat rule saved.');
    }
  }

  function action(id: string) {
    if (id === 'done') void perform(() => onToggle(activeTask.id));
    else if (id === 'priority') void perform(() => onUpdate(activeTask.id, { priority: activeTask.priority > 0 ? 0 : 1 }), activeTask.priority > 0 ? 'Priority removed.' : 'Priority set.');
    else if (id === 'copy') void perform(() => copyText(activeTask.title), 'Task copied.');
    else if (id === 'edit') {
      setValue(activeTask.title);
      setFormError(null);
      setMode('edit');
    } else if (id === 'due') openDate('due');
    else if (id === 'reminder') openDate('reminder');
    else if (id === 'repeat') openRepeat();
    else if (id === 'move') setMode('move');
    else if (id === 'delete' && window.confirm(`Delete “${activeTask.title}”?`)) void perform(() => onDelete(activeTask.id), 'Task deleted.');
  }

  const title = mode === 'menu' ? 'Task options'
    : mode === 'edit' ? 'Edit task'
      : mode === 'due' ? 'Due date'
        : mode === 'reminder' ? 'Reminder'
          : mode === 'repeat' ? 'Repeat'
            : 'Move to';

  return (
    <Sheet title={title} labelledBy="task-actions-title" onClose={close}>
      <h2 id="task-actions-title">{title}</h2>
      {mode === 'menu' && <>
        <p className="sheet-task-title">{activeTask.title}</p>
        <div className="action-grid">
          {menu.map(([id, icon, label]) => (
            <button className={`task-action${id === 'delete' ? ' destructive' : ''}`} key={id} onClick={() => action(id)}>
              <span aria-hidden="true">{icon}</span>
              {id === 'done' && activeTask.done ? 'Undo' : id === 'priority' && activeTask.priority > 0 ? 'Normal' : label}
            </button>
          ))}
        </div>
      </>}
      {mode === 'edit' && <form onSubmit={submit}>
        <label htmlFor="task-edit-title">Task title</label>
        <input id="task-edit-title" value={value} onChange={(event) => setValue(event.target.value)} maxLength={200} autoFocus />
        <div className="sheet-actions"><button type="button" className="button" onClick={() => setMode('menu')}>Cancel</button><button className="button primary" disabled={busy}>Save</button></div>
      </form>}
      {(mode === 'due' || mode === 'reminder') && <form onSubmit={submit}>
        <label htmlFor="task-date">{mode === 'due' ? 'Due date' : 'Reminder time'}</label>
        <input id="task-date" type={mode === 'due' ? 'date' : 'datetime-local'} value={value} onChange={(event) => setValue(event.target.value)} />
        <p className="hint">{mode === 'reminder' ? 'This saves the reminder time. Alarm playback is handled in a later phase.' : 'Tasks before today are marked overdue.'}</p>
        <div className="sheet-actions">
          {((mode === 'due' && activeTask.dueAt !== null) || (mode === 'reminder' && activeTask.remindAt !== null)) && <button type="button" className="button destructive" onClick={() => { setValue(''); void perform(() => onUpdate(activeTask.id, mode === 'due' ? { dueAt: null } : { remindAt: null }), 'Date cleared.'); }}>Clear</button>}
          <button type="button" className="button" onClick={() => setMode('menu')}>Cancel</button>
          <button className="button primary" disabled={busy}>Save</button>
        </div>
      </form>}
      {mode === 'repeat' && <form onSubmit={submit}>
        {unknownRepeat && <p className="hint warning">The existing repeat value is preserved unless you save a replacement.</p>}
        <div className="repeat-fields"><label htmlFor="repeat-count">Every</label><input id="repeat-count" type="number" min="1" max="999" value={repeatCount} onChange={(event) => setRepeatCount(event.target.value)} /><select aria-label="Repeat unit" value={repeatUnit} onChange={(event) => setRepeatUnit(event.target.value as RecurrenceUnit)}>{units.map((unit) => <option key={unit} value={unit}>{unit}{unit === 'week' ? '' : 's'}</option>)}</select></div>
        {repeatUnit === 'week' && <div className="weekday-options" role="group" aria-label="Repeat weekdays">{weekdays.map((day, index) => <button type="button" className={`chip${repeatDays.includes(index) ? ' on' : ''}`} aria-pressed={repeatDays.includes(index)} key={day} onClick={() => setRepeatDays((selected) => selected.includes(index) ? selected.filter((value) => value !== index) : [...selected, index].sort())}>{day}</button>)}</div>}
        <p className="hint">When a repeat task is completed, this task moves to its next occurrence.</p>
        <div className="sheet-actions">
          {activeTask.recurrence != null && <button type="button" className="button" onClick={() => {
            if (unknownRepeat && !window.confirm('Remove this unrecognized saved repeat value?')) return;
            void perform(() => onUpdate(activeTask.id, { recurrence: null }), 'Repeat removed.');
          }}>Never</button>}
          <button type="button" className="button" onClick={() => setMode('menu')}>Cancel</button>
          <button className="button primary" disabled={busy}>{unknownRepeat ? 'Replace rule' : 'Save'}</button>
        </div>
      </form>}
      {mode === 'move' && <div>
        <p className="hint">Move this task to another list.</p>
        <div className="move-options">{lists.filter((list) => list.id !== activeTask.listId).map((list) => <button className="button move-option" key={list.id} onClick={() => void perform(() => onUpdate(activeTask.id, { listId: list.id }), `Moved to ${list.name}.`)}>{list.name}</button>)}</div>
        {!lists.some((list) => list.id !== activeTask.listId) && <p className="hint">Create another list to move this activeTask.</p>}
        <div className="sheet-actions"><button className="button" onClick={() => setMode('menu')}>Cancel</button></div>
      </div>}
      {formError && <p className="inline-error" role="alert">{formError}</p>}
    </Sheet>
  );
}
