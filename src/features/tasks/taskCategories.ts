import type { TaskModel } from './taskTypes.ts';

export type ActiveTaskCategory = 'previous' | 'today' | 'later' | 'noDueDate';
export type ActiveTaskGroups = Record<ActiveTaskCategory, TaskModel[]>;

/** A sortable local calendar-date key; deliberately avoids elapsed-time comparisons. */
export function localTaskDateKey(timestamp: number): string {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function categorizeActiveTasks(tasks: TaskModel[], now = Date.now()): ActiveTaskGroups {
  const todayKey = localTaskDateKey(now);
  const groups: ActiveTaskGroups = { previous: [], today: [], later: [], noDueDate: [] };
  for (const task of tasks) {
    if (task.done) continue;
    const dueKey = task.dueAt === null ? '' : localTaskDateKey(task.dueAt);
    const category: ActiveTaskCategory = !dueKey
      ? 'noDueDate'
      : dueKey < todayKey ? 'previous'
        : dueKey > todayKey ? 'later' : 'today';
    groups[category].push(task);
  }
  return groups;
}

export function nextLocalMidnight(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  next.setDate(next.getDate() + 1);
  return next.getTime();
}
