
import { invoke, isTauri } from '@tauri-apps/api/core';

export interface NativeReminder {
  taskId: string;
  title: string;
  reminderAt: number;
  scheduledAt: number;
}

const DIAG_KEY = 'check-spot-reminder-diag';

function diag(entry: string): void {
  const record = { ts: Date.now(), entry };
  void invoke('write_reminder_frontend_diag', { entry }).catch(() => {
    // Diagnostic export is best effort and must never interrupt synchronization.
  });
  try {
    const existing = window.localStorage.getItem(DIAG_KEY);
    const log = existing ? JSON.parse(existing) : [];
    if (!Array.isArray(log)) return;
    log.push(record);
    if (log.length > 200) log.splice(0, log.length - 200);
    window.localStorage.setItem(DIAG_KEY, JSON.stringify(log));
  } catch {
    // Diagnostics must never break the sync path.
  }
}

export async function syncNativeReminders(
  reminders: NativeReminder[],
): Promise<void> {
  const tauri = isTauri();
  diag(`stage7_isTauri=${tauri} remindersCount=${reminders.length}`);
  if (!tauri) {
    diag('stage7_early_return_not_tauri');
    return;
  }

  diag('stage8_invoke_start');
  try {
    await invoke('sync_native_reminders', { reminders });
    diag('stage8_invoke_success');
  } catch (error) {
    diag(`stage8_invoke_failed ${error instanceof Error ? error.message : String(error)}`);
    throw error;
  }
}
