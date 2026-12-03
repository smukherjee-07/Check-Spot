import { useCallback, useEffect, useState } from 'react';
import { taskService } from '../../tasks/taskService';
import { subscribeTaskChanges } from '../../tasks/taskEvents';
import type { TaskModel, TaskSchedule, TaskUpdate } from '../../tasks/taskTypes';

export function useCalendarTasks() {
  const [tasks, setTasks] = useState<TaskModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true;
    setLoading(true);
    taskService.listAll().then((records) => { if (current) { setTasks(records); setError(null); } })
      .catch((reason: unknown) => { if (current) setError(reason instanceof Error ? reason.message : 'Calendar tasks could not be loaded.'); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [revision]);
  useEffect(() => subscribeTaskChanges(() => setRevision((value) => value + 1)), []);
  const perform = useCallback(async <T,>(operation: () => Promise<T>): Promise<T> => {
    setError(null);
    try { return await operation(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Task change could not be saved.'); throw reason; }
  }, []);
  return {
    tasks, loading, error,
    create: (title: string, listId: string, schedule?: TaskSchedule) => perform(() => taskService.create(title, listId, schedule)),
    update: (id: string, changes: TaskUpdate) => perform(() => taskService.update(id, changes)),
    toggleDone: (id: string) => perform(() => taskService.toggleDone(id)),
    deleteTask: (id: string) => perform(() => taskService.delete(id)),
  };
}
