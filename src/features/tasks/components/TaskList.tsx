import { useMemo, useState } from 'react';
import type { LegacyListRecord } from '../../../db/schema';
import type { TaskModel, TaskUpdate } from '../taskTypes';
import TaskActions from './TaskActions';
import TaskCard from './TaskCard';
import CompletedTasks from './CompletedTasks';

interface TaskListProps {
  tasks: TaskModel[];
  lists: LegacyListRecord[];
  loading: boolean;
  onToggle: (id: string) => Promise<{ advanced: boolean }>;
  onUpdate: (id: string, changes: TaskUpdate) => Promise<unknown>;
  onDelete: (id: string) => Promise<unknown>;
  onClearCompleted: () => Promise<number>;
  onNotify: (message: string) => void;
  onError: (message: string) => void;
  onOpenNotes: (task: TaskModel) => void;
  countdowns?: Record<string, string>;
}

export default function TaskList({ tasks, lists, loading, onToggle, onUpdate, onDelete, onClearCompleted, onNotify, onError, onOpenNotes, countdowns }: TaskListProps) {
  const [actionsTask, setActionsTask] = useState<TaskModel | null>(null);
  const activeTasks = useMemo(() => tasks.filter((task) => !task.done).sort((left, right) => right.priority - left.priority || left.createdAt - right.createdAt), [tasks]);
  const completedTasks = useMemo(() => tasks.filter((task) => task.done).sort((left, right) => (right.doneAt ?? 0) - (left.doneAt ?? 0)), [tasks]);

  async function toggle(task: TaskModel) {
    try {
      const result = await onToggle(task.id);
      if (result.advanced) onNotify('Next occurrence scheduled.');
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : 'Task could not be updated.');
    }
  }

  async function clearCompleted() {
    if (!completedTasks.length || !window.confirm(`Clear ${completedTasks.length} completed task${completedTasks.length === 1 ? '' : 's'}?`)) return;
    try {
      const cleared = await onClearCompleted();
      onNotify(`${cleared} completed task${cleared === 1 ? '' : 's'} cleared.`);
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : 'Completed tasks could not be cleared.');
    }
  }

  return (
    <>
      <section className="task-list" aria-label="Task list" aria-live="polite">
        {loading && <p className="empty" role="status">Loading tasks…</p>}
        {!loading && !activeTasks.length && !completedTasks.length && <p className="empty">Nothing to do. Add a task below.</p>}
        {!loading && activeTasks.map((task, index) => <TaskCard key={task.id} task={task} sequence={index + 1} onToggle={toggle} onActions={setActionsTask} onNotes={onOpenNotes} countdown={countdowns?.[task.id]} />)}
        {!loading && <CompletedTasks tasks={completedTasks} startSequence={activeTasks.length + 1} onToggle={toggle} onActions={setActionsTask} onNotes={onOpenNotes} onClear={() => void clearCompleted()} countdowns={countdowns} />}
      </section>
      <TaskActions
        task={actionsTask}
        lists={lists}
        onClose={() => setActionsTask(null)}
        onUpdate={onUpdate}
        onToggle={onToggle}
        onDelete={onDelete}
        onNotify={onNotify}
        onError={onError}
      />
    </>
  );
}
