import { useState } from 'react';
import type { TaskModel } from '../taskTypes';
import TaskCard from './TaskCard';

interface CompletedTasksProps {
  tasks: TaskModel[];
  startSequence: number;
  onToggle: (task: TaskModel) => void;
  onActions: (task: TaskModel) => void;
  onNotes: (task: TaskModel) => void;
  onClear: () => void;
  countdowns?: Record<string, string>;
}

export default function CompletedTasks({ tasks, startSequence, onToggle, onActions, onNotes, onClear, countdowns }: CompletedTasksProps) {
  const [open, setOpen] = useState(true);
  if (!tasks.length) return null;

  return (
    <section className="completed-section" aria-label="Completed tasks">
      <div className="completed-heading">
        <button className={`completed-toggle${open ? '' : ' shut'}`} onClick={() => setOpen((value) => !value)} aria-expanded={open}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          Completed tasks ({tasks.length})
        </button>
        <button className="text-button" onClick={onClear}>Clear</button>
      </div>
      {open && tasks.map((task, index) => (
        <TaskCard key={task.id} task={task} sequence={startSequence + index} onToggle={onToggle} onActions={onActions} onNotes={onNotes} countdown={countdowns?.[task.id]} />
      ))}
    </section>
  );
}
