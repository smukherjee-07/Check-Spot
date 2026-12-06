import { taskService } from '../tasks/taskService.ts';
import { syncNativeReminders } from './nativeReminderService.ts';
import { alarmSettingsService } from './alarmSettingsService.ts';
import { alarmEngine } from './alarmEngine.ts';
import { notifyReminder } from './notificationService.ts';
import { ReminderScheduler } from './reminderScheduler.ts';

export const reminderScheduler = new ReminderScheduler({
  listTasks: () => taskService.listAll(),
  getStates: () => alarmSettingsService.getReminderStates(),
  saveStates: (states) => alarmSettingsService.saveReminderStates(states),
  getSettings: () => alarmSettingsService.get(),
  getCustomSound: () => alarmSettingsService.getCustomSound(),
  playAlarm: (settings, customSound) => alarmEngine.play(settings, customSound),
  isPlaying: () => alarmEngine.isPlaying(),
  isAudioReady: () => alarmEngine.isReady(),
  stopAlarm: () => alarmEngine.stop(),
  disposeAlarm: () => alarmEngine.dispose(),
  notify: notifyReminder,
  syncNativeReminders,
  onError: (message) => {
    if (message) console.warn(`Reminder scheduling: ${message}`);
  },
});
