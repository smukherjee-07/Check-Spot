import type { TaskModel } from '../tasks/taskTypes';

export type AlarmTone = 'classic' | 'digital' | 'chime' | 'siren' | 'pulse' | 'custom';

export interface AlarmSettings {
  tone: AlarmTone;
  volume: number;
  snoozeMinutes: number;
}

export interface AlarmReminder {
  task: TaskModel;
  scheduledAt: number;
  snoozedUntil: number | null;
}

export interface ReminderSnapshot {
  now: number;
  active: AlarmReminder[];
  upcoming: AlarmReminder[];
  audioError: string | null;
}

export interface ReminderStateRecord {
  reminderAt: number;
  dismissed?: boolean;
  snoozeUntil?: number;
  notified?: boolean;
}

export type ReminderStateMap = Record<string, ReminderStateRecord>;

export const DEFAULT_ALARM_SETTINGS: AlarmSettings = {
  tone: 'classic',
  volume: 0.65,
  snoozeMinutes: 7,
};
