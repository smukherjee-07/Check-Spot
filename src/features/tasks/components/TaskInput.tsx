import { useState, type FormEvent } from 'react';
import type { TaskSchedule } from '../taskTypes';
import RecognitionPreview, { type SmartTaskTimes } from '../../smart-input/components/RecognitionPreview';
import { useSmartInput } from '../../smart-input/useSmartInput';

interface TaskInputProps {
  disabled?: boolean;
  onCreate: (title: string, schedule?: TaskSchedule) => Promise<unknown>;
}

export default function TaskInput({ disabled = false, onCreate }: TaskInputProps) {
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const smartInput = useSmartInput();

  async function createTask(taskTitle: string, times?: SmartTaskTimes) {
    if (saving || disabled) return;
    setSaving(true);
    setError(null);
    try {
      await onCreate(taskTitle, times);
      setTitle('');
      smartInput.setRecognition(null);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Task could not be added.';
      setError(message);
      throw reason;
    } finally {
      setSaving(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || disabled || !title.trim()) return;
    setError(null);
    try {
      const recognition = smartInput.inspect(title);
      if (recognition.needsPreview) return;
    } catch {
      // A parsing problem must not prevent the established manual task flow.
    }
    try {
      await createTask(title.trim());
    } catch {
      // The inline error is displayed beside the regular task input.
    }
  }

  return (
    <>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <form id="add" className="wrap add-task" onSubmit={(event) => void submit(event)}>
        <input
          id="in"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Add a task…"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={200}
          aria-label="Task title"
          disabled={disabled || saving}
        />
        <button className="icon-button add-button" aria-label="Add task" disabled={disabled || saving || !title.trim()}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        </button>
      </form>
      {smartInput.recognition && <RecognitionPreview
        key={`${smartInput.recognition.referenceAt}:${smartInput.recognition.source}`}
        recognition={smartInput.recognition}
        busy={saving}
        onCancel={() => smartInput.setRecognition(null)}
        onConfirm={async (taskTitle, times) => createTask(taskTitle, times)}
      />}
    </>
  );
}
