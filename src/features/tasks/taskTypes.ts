export type RecurrenceUnit = 'minute' | 'hour' | 'day' | 'week' | 'month';

/** The legacy source stores recurrence in `rep` using this shape. */
export interface LegacyRecurrence {
  n: number;
  u: RecurrenceUnit;
  days?: number[];
}

/** UI-facing names; the `legacy` object remains the lossless source for writes. */
export interface TaskModel {
  id: string;
  title: string;
  listId: string;
  done: boolean;
  priority: number;
  createdAt: number;
  dueAt: number | null;
  remindAt: number | null;
  recurrence: unknown;
  doneAt: number | null;
}

export type TaskUpdate = Partial<Pick<
  TaskModel,
  'title' | 'listId' | 'priority' | 'dueAt' | 'remindAt' | 'recurrence'
>>;

export interface TaskSchedule {
  dueAt?: number | null;
  remindAt?: number | null;
}

export function isLegacyRecurrence(value: unknown): value is LegacyRecurrence {
  if (!value || typeof value !== 'object') return false;
  const rule = value as Partial<LegacyRecurrence>;
  const units: RecurrenceUnit[] = ['minute', 'hour', 'day', 'week', 'month'];
  return Number.isInteger(rule.n)
    && (rule.n ?? 0) > 0
    && units.includes(rule.u as RecurrenceUnit)
    && (rule.days === undefined || (
      Array.isArray(rule.days)
      && rule.days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    ));
}

export function advanceLegacyOccurrence(
  timestamp: number,
  rule: LegacyRecurrence,
  floor = Date.now(),
): number {
  const interval = Math.max(1, rule.n);
  const date = new Date(timestamp);

  if (!Number.isFinite(date.getTime())) return timestamp;
  if (rule.u === 'minute' || rule.u === 'hour') {
    const step = interval * (rule.u === 'hour' ? 3_600_000 : 60_000);
    return timestamp + Math.max(1, Math.ceil((floor - timestamp + 1) / step)) * step;
  }

  if (rule.u === 'week' && rule.days?.length) {
    for (let attempts = 0; attempts < 900; attempts += 1) {
      date.setDate(date.getDate() + 1);
      if (rule.days.includes(date.getDay()) && date.getTime() > floor) return date.getTime();
    }
    return date.getTime();
  }

  let attempts = 0;
  do {
    if (rule.u === 'month') date.setMonth(date.getMonth() + interval);
    else date.setDate(date.getDate() + interval * (rule.u === 'week' ? 7 : 1));
    attempts += 1;
  } while (date.getTime() <= floor && attempts < 3000);
  return date.getTime();
}
