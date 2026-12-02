type TaskChangeListener = () => void;
const listeners = new Set<TaskChangeListener>();

export function subscribeTaskChanges(listener: TaskChangeListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function publishTaskChange(): void {
  for (const listener of [...listeners]) listener();
}
