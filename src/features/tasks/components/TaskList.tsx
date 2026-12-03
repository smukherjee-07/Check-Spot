import { useEffect, useMemo, useState } from 'react';
import type { LegacyListRecord } from '../../../db/schema';
import type { TaskModel, TaskUpdate } from '../taskTypes';
import TaskActions from './TaskActions';
import TaskCard from './TaskCard';
import CompletedTasks from './CompletedTasks';
import { categorizeActiveTasks, nextLocalMidnight, type ActiveTaskCategory } from '../taskCategories';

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
  const [now, setNow] = useState(() => new Date());
  const [expanded, setExpanded] = useState<Record<ActiveTaskCategory, boolean>>({ previous: false, today: true, later: false, noDueDate: false });
  const activeGroups = useMemo(() => {
    const groups = categorizeActiveTasks(tasks, now.getTime());
    for (const group of Object.values(groups)) group.sort((left, right) => right.priority - left.priority || left.createdAt - right.createdAt);
    return groups;
  }, [tasks, now]);
  const activeCount = Object.values(activeGroups).reduce((count, group) => count + group.length, 0);
  const completedTasks = useMemo(() => tasks.filter((task) => task.done).sort((left, right) => (right.doneAt ?? 0) - (left.doneAt ?? 0)), [tasks]);

  useEffect(() => {
    let timer = 0;
    const refresh = () => {
      const current = new Date();
      setNow(current);
      window.clearTimeout(timer);
      timer = window.setTimeout(refresh, Math.max(1, nextLocalMidnight(current) - current.getTime() + 25));
    };
    const resume = () => { if (!document.hidden) refresh(); };
    refresh();
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('focus', resume);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('focus', resume);
    };
  }, []);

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
        {!loading && <>
          {(['previous', 'today', 'later', 'noDueDate'] as const).map((category) => {
            const group = activeGroups[category];
            const title = category === 'noDueDate' ? 'No due date' : category[0].toUpperCase() + category.slice(1);
            const isExpanded = expanded[category];
            return <section className="task-category" key={category} aria-label={`${title} tasks`}>
              <h2 className="task-category-heading"><button className={`task-category-toggle${isExpanded ? '' : ' shut'}`} aria-expanded={isExpanded} onClick={() => setExpanded((state) => ({ ...state, [category]: !state[category] }))}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                <span>{title}</span><span className="task-category-count">{group.length}</span>
              </button></h2>
              {isExpanded && group.map((task, index) => <TaskCard key={task.id} task={task} sequence={index + 1} onToggle={toggle} onActions={setActionsTask} onNotes={onOpenNotes} countdown={countdowns?.[task.id]} />)}
            </section>;
          })}
          {!activeCount && !completedTasks.length && <p className="empty">Nothing to do. Add a task below.</p>}
          <CompletedTasks tasks={completedTasks} startSequence={activeCount + 1} onToggle={toggle} onActions={setActionsTask} onNotes={onOpenNotes} onClear={() => void clearCompleted()} countdowns={countdowns} />
        </>}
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
