import { useCallback, useEffect, useState } from 'react';
import Sheet from '../../../components/Sheet';
import { alarmSettingsService } from '../alarmSettingsService.ts';
import type { AlarmReminder } from '../reminderTypes';

interface AlarmInterfaceProps {
  reminders: AlarmReminder[];
  audioError: string | null;
  onSnooze: (taskId: string) => Promise<void>;
  onDismiss: (taskId: string) => Promise<void>;
  onEnableAudio: () => Promise<void>;
}

function scheduledLabel(timestamp: number): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(timestamp);
}

export default function AlarmInterface({ reminders, audioError, onSnooze, onDismiss, onEnableAudio }: AlarmInterfaceProps) {
  const [busy, setBusy] = useState(false);
  const [snoozeMinutes, setSnoozeMinutes] = useState(7);
  const lockedClose = useCallback(() => undefined, []);
  useEffect(() => {
    void alarmSettingsService.get().then((settings) => setSnoozeMinutes(settings.snoozeMinutes)).catch(() => undefined);
  }, []);
  if (!reminders.length) return null;

  async function act(operation: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try { await operation(); } finally { setBusy(false); }
  }

  return (
    <Sheet title="Alarm ringing" labelledBy="alarm-title" onClose={lockedClose}>
      <div className="alarm-interface" aria-live="assertive">
        <p className="alarm-state">Alarm ringing</p>
        <h2 id="alarm-title">{reminders.length === 1 ? reminders[0].task.title : `${reminders.length} reminders`}</h2>
        {audioError && <><p className="inline-error" role="alert">{audioError} The reminder remains visible here.</p><button className="button" disabled={busy} onClick={() => void act(onEnableAudio)}>Enable alarm sound</button></>}
        <div className="alarm-reminders">
          {reminders.map((reminder) => <article className="alarm-reminder" key={reminder.task.id}>
            {reminders.length > 1 && <h3>{reminder.task.title}</h3>}
            <p>Reminder time {scheduledLabel(reminder.task.remindAt!)}</p>
            {reminder.snoozedUntil !== null && <p>Snoozed until {scheduledLabel(reminder.snoozedUntil)}</p>}
            <div className="sheet-actions">
              <button className="button" disabled={busy} onClick={() => void act(() => onSnooze(reminder.task.id))}>Snooze {snoozeMinutes} min</button>
              <button className="button primary" disabled={busy} onClick={() => void act(() => onDismiss(reminder.task.id))}>Dismiss</button>
            </div>
          </article>)}
        </div>
      </div>
    </Sheet>
  );
}
