import type { TaskModel } from '../tasks/taskTypes.ts';
import { subscribeTaskChanges } from '../tasks/taskEvents.ts';
import type { AlarmSettings, AlarmReminder, ReminderSnapshot, ReminderStateMap } from './reminderTypes.ts';
import { DEFAULT_ALARM_SETTINGS } from './reminderTypes.ts';
import type { NativeReminder } from './nativeReminderService.ts';
import { invoke } from '@tauri-apps/api/core';

export interface ReminderSchedulerDependencies {
  listTasks: () => Promise<TaskModel[]>;
  getStates: () => Promise<ReminderStateMap>;
  saveStates: (states: ReminderStateMap) => Promise<void>;
  getSettings: () => Promise<AlarmSettings>;
  getCustomSound: () => Promise<Blob | undefined>;
  playAlarm: (settings: AlarmSettings, customSound?: Blob) => Promise<void>;
  isPlaying: () => boolean;
  isAudioReady?: () => boolean;
  stopAlarm: () => void;
  disposeAlarm?: () => void | Promise<void>;
  notify: (task: TaskModel, reminderAt: number) => boolean;
  syncNativeReminders?: (reminders: NativeReminder[]) => Promise<void>;
  now?: () => number;
  setTimer?: (callback: () => void, delay: number) => number;
  clearTimer?: (handle: number) => void;
  onError?: (message: string | null) => void;
}

const UPDATE_INTERVAL = 30_000;

const DIAG_KEY = 'check-spot-reminder-diag';

function diag(entry: string): void {
  const record = { ts: Date.now(), entry };
  void invoke('write_reminder_frontend_diag', { entry }).catch(() => {
    // Diagnostic export is best effort and must never interrupt scheduling.
  });
  try {
    const existing = window.localStorage.getItem(DIAG_KEY);
    const log = existing ? JSON.parse(existing) : [];
    if (!Array.isArray(log)) return;
    log.push(record);
    if (log.length > 200) log.splice(0, log.length - 200);
    window.localStorage.setItem(DIAG_KEY, JSON.stringify(log));
  } catch {
    // Diagnostics must never break the scheduler.
  }
}

export function countdownLabel(targetAt: number, now: number): string | null {
  const remaining = targetAt - now;
  if (!Number.isFinite(remaining) || remaining <= 0) return null;
  const minutes = Math.ceil(remaining / 60_000);
  if (minutes < 60) return `in ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `in ${hours} hr${hours === 1 ? '' : 's'}${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
  const days = Math.floor(hours / 24);
  return `in ${days} day${days === 1 ? '' : 's'}${hours % 24 ? ` ${hours % 24} hr` : ''}`;
}

export class ReminderScheduler {
  private readonly now: () => number;
  private readonly setTimer: (callback: () => void, delay: number) => number;
  private readonly clearTimer: (handle: number) => void;
  private timer: number | null = null;
  private running = false;
  private pendingRefresh = Promise.resolve();
  private listeners = new Set<(snapshot: ReminderSnapshot) => void>();
  private unsubTaskChanges: (() => void) | null = null;
  private states: ReminderStateMap = {};
  private active: AlarmReminder[] = [];
  private snapshot: ReminderSnapshot = { now: Date.now(), active: [], upcoming: [], audioError: null };
  private readonly dependencies: ReminderSchedulerDependencies;

  constructor(dependencies: ReminderSchedulerDependencies) {
    this.dependencies = dependencies;
    this.now = dependencies.now ?? Date.now;
    this.setTimer = dependencies.setTimer ?? ((callback, delay) => window.setTimeout(callback, delay));
    this.clearTimer = dependencies.clearTimer ?? ((handle) => window.clearTimeout(handle));
  }

  getSnapshot(): ReminderSnapshot { return this.snapshot; }

  subscribe(listener: (snapshot: ReminderSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  start(): () => void {
    if (!this.running) {
      this.running = true;
      diag('stage1_start_called');
      this.unsubTaskChanges = subscribeTaskChanges(() => { void this.refresh(); });
      document.addEventListener('visibilitychange', this.onResume);
      window.addEventListener('focus', this.onResume);
      window.addEventListener('pageshow', this.onResume);
      void this.refresh();
    }
    return () => this.stop();
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.unsubTaskChanges?.();
    this.unsubTaskChanges = null;
    document.removeEventListener('visibilitychange', this.onResume);
    window.removeEventListener('focus', this.onResume);
    window.removeEventListener('pageshow', this.onResume);
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
    this.dependencies.stopAlarm();
    void this.dependencies.disposeAlarm?.();
  }

  refresh(): Promise<void> {
    this.pendingRefresh = this.pendingRefresh.then(() => this.reconcile()).catch((error: unknown) => {
      this.dependencies.onError?.(error instanceof Error ? error.message : 'Reminders could not be refreshed.');
      this.publish({ ...this.snapshot, now: this.now(), audioError: error instanceof Error ? error.message : 'Reminders could not be refreshed.' });
    });
    return this.pendingRefresh;
  }

  async snooze(taskId: string, minutes?: number): Promise<void> {
    const active = this.active.find((item) => item.task.id === taskId);
    if (!active) return;
    const settings = await this.dependencies.getSettings().catch(() => DEFAULT_ALARM_SETTINGS);
    this.states[taskId] = {
      reminderAt: active.task.remindAt!,
      snoozeUntil: this.now() + Math.max(1, minutes ?? settings.snoozeMinutes) * 60_000,
      notified: false,
    };
    await this.dependencies.saveStates(this.states);
    await this.refresh();
  }

  async dismiss(taskId: string): Promise<void> {
    const active = this.active.find((item) => item.task.id === taskId);
    if (!active) return;
    this.states[taskId] = { reminderAt: active.task.remindAt!, dismissed: true, notified: true };
    await this.dependencies.saveStates(this.states);
    await this.refresh();
  }

  private onResume = (): void => {
    if (document.hidden) {
      this.dependencies.stopAlarm();
      this.active = [];
      this.publish({ ...this.snapshot, now: this.now(), active: [] });
      return;
    }
    void this.refresh();
  };

  private async reconcile(): Promise<void> {
    if (!this.running) return;
    const now = this.now();
    diag('stage2_reconcile_executed');
    const [tasks, savedStates] = await Promise.all([this.dependencies.listTasks(), this.dependencies.getStates()]);
    diag(`stage3_listTasks_returned count=${tasks.length}`);
    const pendingTasks = tasks.filter((task) => !task.done && task.remindAt !== null && Number.isFinite(task.remindAt));
    diag(`stage4_pending_filter count=${pendingTasks.length} doneTasks=${tasks.filter(t => t.done).length} nullRemind=${tasks.filter(t => t.remindAt === null).length}`);
    console.log('[Reminder Debug] All tasks:', tasks);
    console.log('[Reminder Debug] Pending tasks:', pendingTasks);
    const nextStates: ReminderStateMap = {};
    for (const task of pendingTasks) {
      const previous = savedStates[task.id];
      nextStates[task.id] = previous?.reminderAt === task.remindAt ? { ...previous } : { reminderAt: task.remindAt! };
    }

    const due: AlarmReminder[] = [];
    const upcoming: AlarmReminder[] = [];
    let statesChanged = Object.keys(savedStates).length !== Object.keys(nextStates).length;
    for (const [id, state] of Object.entries(nextStates)) {
      if (JSON.stringify(state) !== JSON.stringify(savedStates[id])) statesChanged = true;
      const task = pendingTasks.find((candidate) => candidate.id === id)!;
      if (state.dismissed) continue;
      const scheduledAt = state.snoozeUntil ?? task.remindAt!;
      const reminder = { task, scheduledAt, snoozedUntil: state.snoozeUntil ?? null };
      if (scheduledAt <= now) due.push(reminder);
      else upcoming.push(reminder);
    }

    const settings = await this.dependencies.getSettings().catch(() => DEFAULT_ALARM_SETTINGS);

    // Sync native reminders with Rust before the in-app alarm consumes them.
    // This ensures Windows Scheduled Tasks are registered for upcoming reminders
    // even if the foreground alarm fires first and marks the reminder as notified.
    let syncError: string | null = null;
    try {
        const nativeReminders: NativeReminder[] = pendingTasks.flatMap((task) => {
            const state = nextStates[task.id];

            if (!state) return [];
            if (state.dismissed) return [];

            return [{
                taskId: task.id,
                title: task.title,
                reminderAt: task.remindAt!,
                scheduledAt: state.snoozeUntil ?? task.remindAt!,
            }];
        });
        diag(`stage5_nativeReminders count=${nativeReminders.length}`);
        console.log('[Reminder Debug] Sending to Rust:', nativeReminders);

        diag(`stage6_syncNativeReminders available=${typeof this.dependencies.syncNativeReminders === 'function'}`);
        if (typeof this.dependencies.syncNativeReminders !== 'function') {
            syncError = 'Native reminder sync is not available.';
            this.dependencies.onError?.(syncError);
        } else {
            await this.dependencies.syncNativeReminders(nativeReminders);
            console.log('[Reminder Debug] Rust sync completed.');
        }
    } catch (error) {
        syncError = error instanceof Error ? error.message : 'Native reminder sync failed.';
        console.error('[Reminder Debug] Rust sync failed:', error);
        this.dependencies.onError?.(syncError);
    }

    for (const reminder of due) {
      const state = nextStates[reminder.task.id];
      if (!state.notified && this.dependencies.notify(reminder.task, reminder.task.remindAt!)) {
        state.notified = true;
        statesChanged = true;
      }
    }
    if (statesChanged) await this.dependencies.saveStates(nextStates);

    this.states = nextStates;
    const visibleDue = document.hidden ? [] : due;
    this.active = visibleDue;
    if (!syncError) this.dependencies.onError?.(null);
    diag('stage10_reconcile_completed');
    this.publish({ now, active: visibleDue, upcoming: upcoming.sort((a, b) => a.scheduledAt - b.scheduledAt), audioError: null });

    if (due.length && !document.hidden) {
      if (!this.dependencies.isPlaying()) {
        const sound = settings.tone === 'custom' ? await this.dependencies.getCustomSound() : undefined;
        const playback = this.dependencies.playAlarm(settings, sound);
        if (this.dependencies.isAudioReady?.() === false) {
          this.publish({ ...this.snapshot, audioError: 'Tap Enable alarm sound if your browser has paused audio.' });
          void playback.then(() => this.publish({ ...this.snapshot, audioError: null })).catch((error: unknown) => {
            this.publish({ ...this.snapshot, audioError: error instanceof Error ? error.message : 'Alarm playback failed.' });
          });
        } else {
          try { await playback; }
          catch (error) {
            const message = error instanceof Error ? error.message : 'Alarm playback failed.';
            this.publish({ ...this.snapshot, audioError: message });
          }
        }
      }
    } else if (!due.length) {
      this.dependencies.stopAlarm();
    }
    if (this.running) this.scheduleNext(upcoming, now);
  }

  private scheduleNext(upcoming: AlarmReminder[], now: number): void {
    if (this.timer !== null) this.clearTimer(this.timer);
    const untilNext = upcoming.length ? Math.max(0, upcoming[0].scheduledAt - now) : UPDATE_INTERVAL;
    this.timer = this.setTimer(() => {
      this.timer = null;
      void this.refresh();
    }, Math.min(UPDATE_INTERVAL, untilNext || 1));
  }

  private publish(snapshot: ReminderSnapshot): void {
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener(snapshot);
  }
}
