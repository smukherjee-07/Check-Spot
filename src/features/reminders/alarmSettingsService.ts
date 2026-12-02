import { getRepositories } from '../../db/runtime.ts';
import type { AppRepositories } from '../../db/repositories';
import { DEFAULT_ALARM_SETTINGS, type AlarmSettings, type AlarmTone } from './reminderTypes.ts';

const SETTINGS_KEY = 'settings';
const CUSTOM_SOUND_KEY = 'customSound';
const MAX_SOUND_BYTES = 10 * 1024 * 1024;

function toneFromLegacy(value: unknown): AlarmTone {
  if (value === 'digital' || value === 'chime' || value === 'siren' || value === 'custom') return value;
  if (value === 'pulse' || value === 'soft' || value === 'soft pulse') return 'pulse';
  return 'classic';
}

export function normalizeAlarmSettings(value: unknown): AlarmSettings {
  if (!value || typeof value !== 'object') return DEFAULT_ALARM_SETTINGS;
  const data = value as Record<string, unknown>;
  const volume = typeof data.vol === 'number' ? data.vol : DEFAULT_ALARM_SETTINGS.volume;
  const snoozeMinutes = typeof data.snooze === 'number' ? data.snooze : DEFAULT_ALARM_SETTINGS.snoozeMinutes;
  return {
    tone: toneFromLegacy(data.sound),
    volume: Math.max(0, Math.min(1, volume)),
    snoozeMinutes: Math.max(1, Math.min(60, Math.round(snoozeMinutes))),
  };
}

export function createAlarmSettingsService(getRepos: () => Promise<AppRepositories>) {
  return {
    async get(): Promise<AlarmSettings> {
      const repos = await getRepos();
      return normalizeAlarmSettings(await repos.settings.get(SETTINGS_KEY));
    },
    async save(changes: Partial<AlarmSettings>): Promise<AlarmSettings> {
      const repos = await getRepos();
      const legacy = await repos.settings.get<Record<string, unknown>>(SETTINGS_KEY) ?? {};
      const current = normalizeAlarmSettings(legacy);
      const next = { ...current, ...changes };
      await repos.settings.put(SETTINGS_KEY, {
        ...legacy,
        sound: next.tone,
        vol: next.volume,
        snooze: next.snoozeMinutes,
      });
      return next;
    },
    async getCustomSound(): Promise<Blob | undefined> {
      const repos = await getRepos();
      return repos.settings.getCustomSound();
    },
    async saveCustomSound(sound: Blob): Promise<void> {
      const repos = await getRepos();
      await repos.settings.setCustomSound(sound);
    },
    async removeCustomSound(): Promise<void> {
      const repos = await getRepos();
      await repos.settings.delete(CUSTOM_SOUND_KEY);
    },
    async getReminderStates(): Promise<Record<string, import('./reminderTypes.ts').ReminderStateRecord>> {
      const repos = await getRepos();
      return await repos.settings.get('reminderStates') ?? {};
    },
    async saveReminderStates(states: Record<string, import('./reminderTypes.ts').ReminderStateRecord>): Promise<void> {
      const repos = await getRepos();
      await repos.settings.put('reminderStates', states);
    },
  };
}

export const alarmSettingsService = createAlarmSettingsService(getRepositories);
export { MAX_SOUND_BYTES };
