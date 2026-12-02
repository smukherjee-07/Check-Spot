import { useRef } from 'react';
import type { TaskModel } from '../taskTypes';
import { isLegacyRecurrence } from '../taskTypes';
import { reminderCardLabel } from '../taskDateFields';

interface TaskCardProps {
  task: TaskModel;
  sequence: number;
  onToggle: (task: TaskModel) => void;
  onActions: (task: TaskModel) => void;
  onNotes: (task: TaskModel) => void;
  countdown?: string;
}

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function localDay(timestamp: number): number {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function recurrenceLabel(value: unknown): string | null {
  if (!isLegacyRecurrence(value)) return value == null ? null : 'Repeat rule saved';
  const interval = `Every ${value.n > 1 ? `${value.n} ` : ''}${value.u}${value.n > 1 ? 's' : ''}`;
  return value.u === 'week' && value.days?.length
    ? `${interval} · ${value.days.map((day) => WEEKDAY_NAMES[day]).join(', ')}`
    : interval;
}

export default function TaskCard({ task, sequence, onToggle, onActions, onNotes, countdown }: TaskCardProps) {
  const holdTimer = useRef<number>(0);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const overdue = !task.done && task.dueAt !== null && task.dueAt < localDay(Date.now());
  const repeated = recurrenceLabel(task.recurrence);

  function stopHold() {
    window.clearTimeout(holdTimer.current);
    origin.current = null;
  }

  return (
    <article
      className={`task-card${task.done ? ' done' : ''}${task.priority > 0 && !task.done ? ' priority' : ''}`}
      data-task-id={task.id}
      onPointerDown={(event) => {
        if (event.target instanceof Element && event.target.closest('button')) return;
        origin.current = { x: event.clientX, y: event.clientY };
        holdTimer.current = window.setTimeout(() => onActions(task), 500);
      }}
      onPointerMove={(event) => {
        if (origin.current && Math.hypot(event.clientX - origin.current.x, event.clientY - origin.current.y) > 8) stopHold();
      }}
      onPointerUp={stopHold}
      onPointerLeave={stopHold}
      onPointerCancel={stopHold}
      onContextMenu={(event) => {
        event.preventDefault();
        onActions(task);
      }}
    >
      <span className="task-number" aria-hidden="true">{sequence}.</span>
      <button className="task-check" onClick={() => onToggle(task)} aria-label={task.done ? `Mark ${task.title} active` : `Mark ${task.title} done`}>
        <span className="check-circle">{task.done && <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>}</span>
      </button>
      <div className="task-copy">
        <div className="task-title">{task.title}</div>
        <div className="task-meta">
          <span>Added {new Date(task.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
          {task.dueAt !== null && <span className={overdue ? 'overdue' : ''}>{overdue ? 'Overdue' : 'Due'} {new Date(task.dueAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>}
          {task.remindAt !== null && <span className="task-reminder" aria-label={`Reminder ${reminderCardLabel(task.remindAt)}${countdown ? `, ${countdown}` : ''}`}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg><span>{reminderCardLabel(task.remindAt)}</span>{countdown && <span className="task-countdown">{countdown}</span>}</span>}
          {repeated && <span>{repeated}</span>}
        </div>
      </div>
      <button className="text-button task-notes-button" onClick={() => onNotes(task)}>Notes</button>
      <button className="icon-button more-button" onClick={() => onActions(task)} aria-label={`Options for ${task.title}`}>⋮</button>
    </article>
  );
}
