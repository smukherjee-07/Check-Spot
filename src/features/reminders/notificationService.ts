
import { isTauri } from '@tauri-apps/api/core';
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from '@tauri-apps/plugin-notification';
import type { TaskModel } from '../tasks/taskTypes.ts';
import { nativePlatform } from './nativeReminderService.ts';

export type NotificationSupport = 'unsupported' | NotificationPermission;

export function notificationSupport(): NotificationSupport {
  if (isTauri()) return 'default';

  return 'Notification' in window ? Notification.permission : 'unsupported';
}

export async function getNotificationSupport(): Promise<NotificationSupport> {
  if (!isTauri()) return notificationSupport();

  try {
    return (await isPermissionGranted()) ? 'granted' : 'default';
  } catch {
    return 'unsupported';
  }
}

export async function requestNotificationPermission(): Promise<NotificationSupport> {
  if (isTauri()) {
    return requestPermission();
  }

  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;

  return Notification.requestPermission();
}

export function notifyReminder(task: TaskModel, reminderAt: number): boolean {
  try {
    if (isTauri()) {
      const platform = nativePlatform();
      if (platform === 'windows' || platform === 'android') {
        return true;
      }

      sendNotification({
        title: 'Check Spot reminder',
        body: task.title,
      });
      return true;
    }

    if (!('Notification' in window) || Notification.permission !== 'granted') {
      return false;
    }

    const notification = new Notification('Check Spot reminder', {
      body: task.title,
      tag: `checkspot-${task.id}-${reminderAt}`,
    });

    notification.onclick = () => {
      window.focus();
      notification.close();
    };

    return true;
  } catch {
    return false;
  }
}
