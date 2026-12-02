/** Format a timestamp for a local datetime input without converting through UTC. */
export function localDateTimeField(timestamp: number | null): string {
  if (timestamp === null) return '';
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return '';
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return `${day}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/**
 * Keep the original timestamp (including seconds and milliseconds) when the
 * datetime-local value has not changed. Changed values are interpreted locally.
 */
export function timestampFromLocalDateTimeField(value: string, originalTimestamp: number | null): number | null {
  if (!value) return null;
  if (originalTimestamp !== null && value === localDateTimeField(originalTimestamp)) return originalTimestamp;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function reminderCardLabel(timestamp: number, now = Date.now()): string {
  const reminder = new Date(timestamp);
  const today = new Date(now);
  const tomorrow = new Date(now);
  today.setHours(0, 0, 0, 0);
  tomorrow.setHours(0, 0, 0, 0);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const reminderDay = new Date(reminder);
  reminderDay.setHours(0, 0, 0, 0);
  const dayLabel = reminderDay.getTime() === today.getTime()
    ? 'Today'
    : reminderDay.getTime() === tomorrow.getTime()
      ? 'Tomorrow'
      : new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(reminder);
  const timeLabel = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(reminder);
  return `${dayLabel}, ${timeLabel}`;
}
