import type { LegacyTaskRecord } from '../../db/schema';
import type { AppRepositories } from '../../db/repositories';
import { getRepositories } from '../../db/runtime.ts';
import { advanceLegacyOccurrence, isLegacyRecurrence, type TaskModel, type TaskSchedule, type TaskUpdate } from './taskTypes.ts';
import { publishTaskChange } from './taskEvents.ts';

export function fromLegacyTask(record: LegacyTaskRecord): TaskModel {
  return {
    id: record.id,
    title: record.title,
    listId: record.list,
    done: record.done,
    priority: record.pri ?? 0,
    createdAt: record.created,
    dueAt: record.due ?? null,
    remindAt: record.remind ?? null,
    recurrence: record.rep ?? null,
    doneAt: record.doneAt ?? null,
  };
}

export function toLegacyTask(
  title: string,
  listId: string,
  now = Date.now(),
  id = globalThis.crypto.randomUUID(),
): LegacyTaskRecord {
  return { id, title, list: listId, done: false, pri: 0, created: now };
}

function applyUpdate(record: LegacyTaskRecord, update: TaskUpdate): LegacyTaskRecord {
  const next: LegacyTaskRecord = { ...record };
  if (Object.hasOwn(update, 'title')) next.title = update.title!.trim();
  if (Object.hasOwn(update, 'listId')) next.list = update.listId!;
  if (Object.hasOwn(update, 'priority')) next.pri = update.priority!;
  if (Object.hasOwn(update, 'dueAt')) next.due = update.dueAt;
  if (Object.hasOwn(update, 'remindAt')) next.remind = update.remindAt;
  if (Object.hasOwn(update, 'recurrence')) next.rep = update.recurrence;
  return next;
}

function startOfLocalDay(timestamp: number): number {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function createTaskService(getRepos: () => Promise<AppRepositories>) {
  return {
    async list(listId: string): Promise<TaskModel[]> {
      const repos = await getRepos();
      return (await repos.tasks.getByList(listId)).map(fromLegacyTask);
    },
    async listAll(): Promise<TaskModel[]> {
      const repos = await getRepos();
      return (await repos.tasks.getAll()).map(fromLegacyTask);
    },
    async create(title: string, listId: string, schedule?: TaskSchedule): Promise<TaskModel> {
      const cleanTitle = title.trim();
      if (!cleanTitle) throw new Error('Enter a task title.');
      const repos = await getRepos();
      const record = toLegacyTask(cleanTitle, listId);
      if (schedule && Object.hasOwn(schedule, 'dueAt')) record.due = schedule.dueAt;
      if (schedule && Object.hasOwn(schedule, 'remindAt')) record.remind = schedule.remindAt;
      await repos.tasks.put(record);
      publishTaskChange();
      return fromLegacyTask(record);
    },
    async update(id: string, update: TaskUpdate): Promise<TaskModel> {
      if (update.title !== undefined && !update.title.trim()) throw new Error('A task title cannot be empty.');
      const repos = await getRepos();
      const updated = await repos.tasks.update(id, (current) => applyUpdate(current, update));
      if (!updated) throw new Error('This task no longer exists. Refresh the list and try again.');
      publishTaskChange();
      return fromLegacyTask(updated);
    },
    async toggleDone(id: string): Promise<{ task: TaskModel; advanced: boolean }> {
      const repos = await getRepos();
      let advanced = false;
      const updated = await repos.tasks.update(id, (current) => {
        if (!current.done && isLegacyRecurrence(current.rep) && (current.remind || current.due)) {
          const now = Date.now();
          advanced = true;
          return {
            ...current,
            remind: current.remind ? advanceLegacyOccurrence(current.remind, current.rep, now) : current.remind,
            due: current.due ? advanceLegacyOccurrence(current.due, current.rep, Math.max(now, startOfLocalDay(now))) : current.due,
          };
        }
        return { ...current, done: !current.done, doneAt: current.done ? null : Date.now() };
      });
      if (!updated) throw new Error('This task no longer exists. Refresh the list and try again.');
      publishTaskChange();
      return { task: fromLegacyTask(updated), advanced };
    },
    async delete(id: string): Promise<void> {
      const repos = await getRepos();
      const deleted = await repos.tasks.delete(id);
      if (!deleted) throw new Error('This task no longer exists. Refresh the list and try again.');
      publishTaskChange();
    },
    async clearCompleted(listId: string): Promise<number> {
      const repos = await getRepos();
      const cleared = await repos.tasks.clearCompleted(listId);
      if (cleared) publishTaskChange();
      return cleared;
    },
    async deleteMany(ids: string[]): Promise<void> {
      const repos = await getRepos();
      for (const id of ids) await repos.tasks.delete(id);
      if (ids.length) publishTaskChange();
    },
  };
}

export const taskService = createTaskService(getRepositories);
