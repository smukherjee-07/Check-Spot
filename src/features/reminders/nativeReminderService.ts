import { invoke, isTauri } from '@tauri-apps/api/core';
import {
  Importance,
  Schedule,
  Visibility,
  cancel,
  createChannel,
  isPermissionGranted,
  sendNotification,
} from '@tauri-apps/plugin-notification';

export interface NativeReminder {
  taskId: string;
  title: string;
  reminderAt: number;
  scheduledAt: number;
}

export type NativePlatform = 'android' | 'windows' | 'other';

const DIAG_KEY = 'check-spot-reminder-diag';
const ANDROID_CHANNEL_ID = 'check-spot-reminders';
const ANDROID_SCHEDULED_KEY = 'check-spot-android-scheduled';

interface AndroidScheduledEntry {
  id: number;
  at: number;
  title: string;
}

let androidChannelPromise: Promise<void> | null = null;

export function nativePlatform(): NativePlatform | null {
  if (!isTauri()) return null;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/Android/i.test(ua)) return 'android';
  if (/Windows/i.test(ua)) return 'windows';
  return 'other';
}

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

function hashTaskId(taskId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < taskId.length; i += 1) {
    hash ^= taskId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const positive = hash & 0x7fffffff;
  return positive === 0 ? 1 : positive;
}

function readAndroidScheduled(): Record<string, AndroidScheduledEntry> {
  try {
    const raw = window.localStorage.getItem(ANDROID_SCHEDULED_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, AndroidScheduledEntry>;
  } catch {
    return {};
  }
}

function writeAndroidScheduled(entries: Record<string, AndroidScheduledEntry>): void {
  try {
    window.localStorage.setItem(ANDROID_SCHEDULED_KEY, JSON.stringify(entries));
  } catch {
    // Storage failures must not break reminder sync.
  }
}

async function ensureAndroidChannel(): Promise<void> {
  if (!androidChannelPromise) {
    androidChannelPromise = createChannel({
      id: ANDROID_CHANNEL_ID,
      name: 'Check Spot reminders',
      importance: Importance.High,
      visibility: Visibility.Public,
      vibration: true,
      lights: true,
    }).catch((error) => {
      androidChannelPromise = null;
      throw error;
    });
  }
  await androidChannelPromise;
}

async function syncAndroidReminders(reminders: NativeReminder[]): Promise<void> {
  const granted = await isPermissionGranted();
  if (!granted) {
    diag('stage8_android_no_permission');
    return;
  }

  await ensureAndroidChannel();

  const now = Date.now();
  const previous = readAndroidScheduled();
  const futureReminders = reminders.filter((reminder) => reminder.scheduledAt > now + 1000);
  const nextByTaskId = new Map<string, NativeReminder>(
    futureReminders.map((reminder) => [reminder.taskId, reminder]),
  );

  const idsToCancel: number[] = [];
  for (const [taskId, prev] of Object.entries(previous)) {
    if (prev.at <= now) continue;
    const next = nextByTaskId.get(taskId);
    if (!next || next.scheduledAt !== prev.at || next.title !== prev.title) {
      idsToCancel.push(prev.id);
    }
  }

  if (idsToCancel.length > 0) {
    await cancel(idsToCancel);
  }

  const nextStored: Record<string, AndroidScheduledEntry> = {};

  for (const reminder of futureReminders) {
    const id = hashTaskId(reminder.taskId);
    const prev = previous[reminder.taskId];
    const unchanged =
      prev !== undefined &&
      prev.id === id &&
      prev.at === reminder.scheduledAt &&
      prev.title === reminder.title;

    if (unchanged) {
      nextStored[reminder.taskId] = prev;
      continue;
    }

    sendNotification({
      id,
      channelId: ANDROID_CHANNEL_ID,
      title: 'Check Spot reminder',
      body: reminder.title,
      schedule: Schedule.at(new Date(reminder.scheduledAt), false, true),
      autoCancel: true,
    });

    nextStored[reminder.taskId] = {
      id,
      at: reminder.scheduledAt,
      title: reminder.title,
    };
  }

  writeAndroidScheduled(nextStored);
}

export async function syncNativeReminders(
  reminders: NativeReminder[],
): Promise<void> {
  const tauri = isTauri();
  const platform = nativePlatform();
  diag(`stage7_isTauri=${tauri} platform=${String(platform)} remindersCount=${reminders.length}`);
  if (!tauri || platform === null) {
    diag('stage7_early_return_not_tauri');
    return;
  }

  if (platform === 'android') {
    diag('stage8_android_sync_start');
    try {
      await syncAndroidReminders(reminders);
      diag('stage8_android_sync_success');
    } catch (error) {
      diag(`stage8_android_sync_failed ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
    return;
  }

  if (platform === 'windows') {
    diag('stage8_invoke_start');
    try {
      await invoke('sync_native_reminders', { reminders });
      diag('stage8_invoke_success');
    } catch (error) {
      diag(`stage8_invoke_failed ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
    return;
  }

  diag('stage8_skip_other_platform');
}
