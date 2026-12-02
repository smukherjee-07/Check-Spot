import { useCallback, useEffect, useState } from 'react';
import { taskService } from '../taskService';
import type { TaskModel, TaskSchedule, TaskUpdate } from '../taskTypes';

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Task changes could not be saved.';
}

export function useTasks(listId: string) {
  const [tasks, setTasks] = useState<TaskModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    taskService.list(listId).then((records) => {
      if (current) {
        setTasks(records);
        setError(null);
      }
    }).catch((reason: unknown) => {
      if (current) setError(message(reason));
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [listId, revision]);

  const perform = useCallback(async <T,>(operation: () => Promise<T>): Promise<T> => {
    setError(null);
    try {
      const value = await operation();
      setRevision((old) => old + 1);
      return value;
    } catch (reason) {
      setError(message(reason));
      throw reason;
    }
  }, []);

  return {
    tasks,
    loading,
    error,
    clearError: () => setError(null),
    create: (title: string, schedule?: TaskSchedule) => perform(() => taskService.create(title, listId, schedule)),
    update: (id: string, changes: TaskUpdate) => perform(() => taskService.update(id, changes)),
    toggleDone: (id: string) => perform(() => taskService.toggleDone(id)),
    deleteTask: (id: string) => perform(() => taskService.delete(id)),
    clearCompleted: () => perform(() => taskService.clearCompleted(listId)),
  };
}
