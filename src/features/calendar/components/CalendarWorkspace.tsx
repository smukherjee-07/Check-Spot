import { useCallback, useMemo, useState, type FormEvent } from 'react';
import Sheet from '../../../components/Sheet';
import type { LegacyListRecord } from '../../../db/schema';
import { timestampFromLocalDateTimeField } from '../../tasks/taskDateFields';
import type { TaskModel, TaskUpdate } from '../../tasks/taskTypes';
import TaskActions from '../../tasks/components/TaskActions';
import { calendarMonthDate, calendarMonthDays, localDateKey, localDayTimestamp } from '../calendarDates';

interface Props {
  tasks: TaskModel[];
  lists: LegacyListRecord[];
  loading: boolean;
  taskError: string | null;
  currentListId: string;
  onCreate: (title: string, listId: string, schedule: { dueAt: number; remindAt?: number | null }) => Promise<unknown>;
  onUpdate: (id: string, changes: TaskUpdate) => Promise<unknown>;
  onToggle: (id: string) => Promise<{ advanced: boolean }>;
  onDelete: (id: string) => Promise<unknown>;
  onNotify: (message: string) => void;
  onError: (message: string) => void;
}

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const monthTitle = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const fullDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

export default function CalendarWorkspace({ tasks, lists, loading, taskError, currentListId, onCreate, onUpdate, onToggle, onDelete, onNotify, onError }: Props) {
  const now = new Date();
  const [month, setMonth] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1));
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [pickerMonth, setPickerMonth] = useState(month.getMonth());
  const [pickerYear, setPickerYear] = useState(month.getFullYear());
  const [selected, setSelected] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [reminderValue, setReminderValue] = useState('');
  const [availableOpen, setAvailableOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionsTask, setActionsTask] = useState<TaskModel | null>(null);
  const closeMonthPicker = useCallback(() => setMonthPickerOpen(false), []);
  const days = useMemo(() => calendarMonthDays(month.getFullYear(), month.getMonth()), [month]);
  const tasksByDay = useMemo(() => {
    const groups = new Map<string, TaskModel[]>();
    for (const task of tasks) {
      if (task.dueAt === null || !Number.isFinite(task.dueAt)) continue;
      const key = localDateKey(new Date(task.dueAt));
      groups.set(key, [...(groups.get(key) ?? []), task]);
    }
    return groups;
  }, [tasks]);
  const selectedTasks = selected ? tasksByDay.get(selected) ?? [] : [];
  const unassigned = selected ? tasks.filter((task) => task.dueAt === null) : [];
  const todayKey = localDateKey(now);

  function navigate(offset: number) {
    setMonth((value) => {
      const next = calendarMonthDate(value.getFullYear(), value.getMonth() + offset);
      return next.getFullYear() < 1 || next.getFullYear() > 9999 ? value : next;
    });
  }
  function openMonthPicker() { setPickerMonth(month.getMonth()); setPickerYear(month.getFullYear()); setMonthPickerOpen(true); }
  function applyMonthPicker(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!Number.isInteger(pickerYear) || pickerYear < 1 || pickerYear > 9999) return;
    setMonth(calendarMonthDate(pickerYear, pickerMonth));
    setMonthPickerOpen(false);
  }
  function goToday() { const today = new Date(); setMonth(new Date(today.getFullYear(), today.getMonth(), 1)); setSelected(localDateKey(today)); }
  function openDay(key: string) { setSelected(key); setNewTitle(''); setReminderEnabled(false); setReminderValue(''); setError(null); }
  function formatSelected() {
    if (!selected) return '';
    const [year, monthNumber, day] = selected.split('-').map(Number);
    return new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(year, monthNumber - 1, day));
  }
  async function createTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !newTitle.trim() || busy) return;
    const [year, monthNumber, day] = selected.split('-').map(Number);
    const schedule: { dueAt: number; remindAt?: number | null } = { dueAt: localDayTimestamp(new Date(year, monthNumber - 1, day)) };
    if (reminderEnabled) {
      if (!reminderValue) { setError('Choose a reminder date and time, or turn the reminder off.'); return; }
      const remindAt = timestampFromLocalDateTimeField(reminderValue, null);
      if (remindAt === null) { setError('Enter a valid reminder date and time.'); return; }
      schedule.remindAt = remindAt;
    }
    setBusy(true); setError(null);
    try { await onCreate(newTitle, currentListId, schedule); setNewTitle(''); setReminderEnabled(false); setReminderValue(''); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Task could not be added.'); }
    finally { setBusy(false); }
  }
  async function assign(task: TaskModel) {
    if (!selected || busy) return;
    const [year, monthNumber, day] = selected.split('-').map(Number);
    setBusy(true); setError(null);
    try { await onUpdate(task.id, { dueAt: localDayTimestamp(new Date(year, monthNumber - 1, day)) }); onNotify('Task added to this date.'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Task could not be assigned.'); }
    finally { setBusy(false); }
  }
  async function clearDue(task: TaskModel) {
    try { await onUpdate(task.id, { dueAt: null }); onNotify('Task removed from this date.'); }
    catch (reason) { onError(reason instanceof Error ? reason.message : 'Task date could not be cleared.'); }
  }
  async function toggle(task: TaskModel) {
    try { const result = await onToggle(task.id); if (result.advanced) onNotify('Next occurrence scheduled.'); }
    catch (reason) { onError(reason instanceof Error ? reason.message : 'Task could not be updated.'); }
  }

  return <main className="calendar-main"><section className="calendar-workspace" aria-label="Monthly calendar">
    <div className="calendar-heading"><div><h2>Calendar</h2><p>Tasks by due date</p></div><div className="calendar-controls">
      <button className="button" onClick={goToday}>Today</button><button className="calendar-arrow" onClick={() => navigate(-1)} aria-label="Previous month">‹</button><button className="calendar-arrow" onClick={() => navigate(1)} aria-label="Next month">›</button>
    </div></div>
    <h3 className="calendar-month" aria-live="polite"><button className="calendar-month-button" onClick={openMonthPicker} aria-label={`Choose month and year, currently ${monthTitle.format(month)}`}>{monthTitle.format(month)}<span aria-hidden="true">⌄</span></button></h3>
    <div className="calendar-grid" role="grid" aria-label={monthTitle.format(month)}>
      {weekdays.map((day) => <div className="calendar-weekday" role="columnheader" key={day}><span className="calendar-weekday-long">{day}</span><span className="calendar-weekday-short">{day.slice(0, 1)}</span></div>)}
      {days.map(({ date, key, inMonth }) => {
        const dayTasks = tasksByDay.get(key) ?? [];
        return <button role="gridcell" aria-label={`${fullDate.format(date)}${dayTasks.length ? `, ${dayTasks.length} task${dayTasks.length === 1 ? '' : 's'}` : ''}`} aria-pressed={selected === key} className={`calendar-day${inMonth ? '' : ' outside'}${key === todayKey ? ' today' : ''}${selected === key ? ' selected' : ''}`} key={key} onClick={() => openDay(key)}>
          <span className="calendar-day-number">{date.getDate()}</span>
          <span className="calendar-day-tasks">{dayTasks.slice(0, 2).map((task) => <span className={`calendar-task-marker${task.done ? ' done' : ''}`} key={task.id}>{task.title}</span>)}{dayTasks.length > 2 && <span className="calendar-overflow">+{dayTasks.length - 2} more</span>}</span>
          {dayTasks.length > 0 && <span className="calendar-mobile-count" aria-hidden="true">{dayTasks.length}</span>}
        </button>;
      })}
    </div>
    {loading && <p className="calendar-status" role="status">Loading tasks…</p>}
    {taskError && <p className="calendar-status inline-error" role="alert">{taskError}</p>}
  </section>
  {monthPickerOpen && <Sheet title="Choose month and year" labelledBy="calendar-month-picker-title" onClose={closeMonthPicker}>
    <h2 id="calendar-month-picker-title">Choose month and year</h2>
    <form className="calendar-month-picker" onSubmit={applyMonthPicker}>
      <label htmlFor="calendar-picker-month">Month</label>
      <select id="calendar-picker-month" value={pickerMonth} onChange={(event) => setPickerMonth(Number(event.target.value))}>
        {Array.from({ length: 12 }, (_, index) => <option key={index} value={index}>{new Intl.DateTimeFormat(undefined, { month: 'long' }).format(calendarMonthDate(2000, index))}</option>)}
      </select>
      <label htmlFor="calendar-picker-year">Year</label>
      <input id="calendar-picker-year" type="number" min="1" max="9999" step="1" required value={pickerYear} onChange={(event) => setPickerYear(Number(event.target.value))} />
      <p className="hint">Choose any year from 1 to 9999. The calendar will show the correct weekdays for that month.</p>
      <div className="sheet-actions"><button type="button" className="button" onClick={() => setMonthPickerOpen(false)}>Cancel</button><button className="button primary">Go to month</button></div>
    </form>
  </Sheet>}
  {selected && <Sheet title={formatSelected()} labelledBy="calendar-day-title" onClose={() => setSelected(null)}>
    <h2 id="calendar-day-title">{formatSelected()}</h2>
    {selectedTasks.length === 0 && <p className="hint">No tasks assigned to this date.</p>}
    <div className="calendar-selected-tasks">{selectedTasks.map((task) => <div className={`calendar-selected-task${task.done ? ' done' : ''}`} key={task.id}>
      <button className="task-check" aria-label={task.done ? `Mark ${task.title} incomplete` : `Mark ${task.title} complete`} onClick={() => void toggle(task)}><span className="check-circle">{task.done ? '✓' : ''}</span></button>
      <button className="calendar-open-task" onClick={() => setActionsTask(task)}><span>{task.title}</span><small>{lists.find((list) => list.id === task.listId)?.name ?? 'Task'}</small></button>
      <button className="text-button destructive" onClick={() => void clearDue(task)} aria-label={`Remove ${task.title} from this date`}>Remove date</button>
    </div>)}</div>
    <form className="calendar-create-form" onSubmit={(event) => void createTask(event)}>
      <label htmlFor="calendar-new-task">New task</label><div className="calendar-create-row"><input id="calendar-new-task" value={newTitle} onChange={(event) => setNewTitle(event.target.value)} maxLength={200} placeholder="Add a task…" /><button className="button primary" disabled={busy || !newTitle.trim()}>Add</button></div>
      <label className="calendar-reminder-toggle"><input type="checkbox" checked={reminderEnabled} onChange={(event) => setReminderEnabled(event.target.checked)} /> Add an optional reminder</label>
      {reminderEnabled && <><label htmlFor="calendar-reminder">Reminder date and time</label><input id="calendar-reminder" type="datetime-local" value={reminderValue} onChange={(event) => setReminderValue(event.target.value)} /></>}
    </form>
    {unassigned.length > 0 && <section className="calendar-assign"><div className="calendar-assign-heading"><h3>Assign an existing task</h3><button className="text-button" onClick={() => setAvailableOpen((value) => !value)}>{availableOpen ? 'Hide' : `Show (${unassigned.length})`}</button></div>
      {availableOpen && <div className="calendar-assign-list">{unassigned.map((task) => <button className="button calendar-assign-item" key={task.id} onClick={() => void assign(task)} disabled={busy}><span>{task.title}</span><small>{lists.find((list) => list.id === task.listId)?.name}</small></button>)}</div>}
    </section>}
    {error && <p className="inline-error" role="alert">{error}</p>}
  </Sheet>}
  <TaskActions task={actionsTask} lists={lists} onClose={() => setActionsTask(null)} onUpdate={onUpdate} onToggle={onToggle} onDelete={onDelete} onNotify={onNotify} onError={onError} />
  </main>;
}
