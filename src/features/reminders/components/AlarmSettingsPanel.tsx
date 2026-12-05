import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { alarmEngine } from '../alarmEngine.ts';
import { alarmSettingsService, MAX_SOUND_BYTES } from '../alarmSettingsService.ts';
import {
  getNotificationSupport,
  requestNotificationPermission,
  type NotificationSupport,
} from '../notificationService.ts';
import { DEFAULT_ALARM_SETTINGS, type AlarmSettings, type AlarmTone } from '../reminderTypes.ts';

interface AlarmSettingsPanelProps {
  alarmActive: boolean;
  onError: (message: string) => void;
  onNotify: (message: string) => void;
}

const tones: { value: AlarmTone; label: string }[] = [
  { value: 'classic', label: 'Classic' },
  { value: 'digital', label: 'Digital' },
  { value: 'chime', label: 'Chime' },
  { value: 'siren', label: 'Siren' },
  { value: 'pulse', label: 'Pulse' },
  { value: 'custom', label: 'Custom audio' },
];

const supportedTypes = new Set(['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/opus', 'audio/mp4', 'audio/aac', 'audio/webm']);

export default function AlarmSettingsPanel({ alarmActive, onError, onNotify }: AlarmSettingsPanelProps) {
  const [settings, setSettings] = useState<AlarmSettings>(DEFAULT_ALARM_SETTINGS);
  const [permission, setPermission] = useState<NotificationSupport>('default');
  const [hasCustomSound, setHasCustomSound] = useState(false);
  const [busy, setBusy] = useState(false);
  const saveQueue = useRef(Promise.resolve());

  useEffect(() => {
    let mounted = true;
    Promise.all([alarmSettingsService.get(), alarmSettingsService.getCustomSound()]).then(([loaded, sound]) => {
      if (mounted) { setSettings(loaded); setHasCustomSound(Boolean(sound)); }
    }).catch((error: unknown) => onError(error instanceof Error ? error.message : 'Alarm settings could not be loaded.'));
    return () => { mounted = false; };
  }, [onError]);

  useEffect(() => {
    let mounted = true;

    getNotificationSupport().then((status) => {
      if (mounted) setPermission(status);
    });

    return () => {
      mounted = false;
    };
  }, []);

  function update(changes: Partial<AlarmSettings>) {
    const next = { ...settings, ...changes };
    setSettings(next);
    if (changes.volume !== undefined) alarmEngine.setVolume(changes.volume);
    saveQueue.current = saveQueue.current.then(async () => { await alarmSettingsService.save(changes); }).catch((error: unknown) => {
      onError(error instanceof Error ? error.message : 'Alarm settings could not be saved.');
    });
  }

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (!supportedTypes.has(file.type.toLowerCase())) { onError('Choose a supported audio file such as MP3, WAV, OGG, AAC, MP4, or WebM.'); return; }
    if (file.size > MAX_SOUND_BYTES) { onError('Audio files must be 10 MB or smaller.'); return; }
    setBusy(true);
    try {
      await alarmEngine.validateCustomSound(file);
      await alarmSettingsService.saveCustomSound(file);
      setHasCustomSound(true);
      update({ tone: 'custom' });
      onNotify('Custom alarm sound saved.');
    } catch (error) {
      onError(error instanceof Error ? error.message : 'The audio file could not be saved.');
    } finally { setBusy(false); }
  }

  async function removeCustomSound() {
    setBusy(true);
    try {
      await alarmSettingsService.removeCustomSound();
      setHasCustomSound(false);
      if (settings.tone === 'custom') update({ tone: 'classic' });
      onNotify('Custom alarm sound removed.');
    } catch (error) {
      onError(error instanceof Error ? error.message : 'The custom sound could not be removed.');
    } finally { setBusy(false); }
  }

  async function preview() {
    setBusy(true);
    try {
      const sound = settings.tone === 'custom' ? await alarmSettingsService.getCustomSound() : undefined;
      if (settings.tone === 'custom' && !sound) throw new Error('Upload a custom sound first, or choose a built in tone.');
      await alarmEngine.preview(settings, sound);
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Alarm playback failed.');
    } finally { setBusy(false); }
  }

  async function enableNotifications() {
    try {
      setPermission(await requestNotificationPermission());
    } catch {
      setPermission(await getNotificationSupport());
    }
  }

  return <div className="alarm-settings">
    <label htmlFor="alarm-tone">Alarm tone</label>
    <select id="alarm-tone" value={settings.tone} onChange={(event) => update({ tone: event.target.value as AlarmTone })}>
      {tones.map((tone) => <option key={tone.value} value={tone.value}>{tone.label}{tone.value === 'custom' && !hasCustomSound ? ' unavailable' : ''}</option>)}
    </select>
    <label htmlFor="alarm-volume">Volume {Math.round(settings.volume * 100)}%</label>
    <input id="alarm-volume" type="range" min="0" max="1" step="0.05" value={settings.volume} onChange={(event) => update({ volume: Number(event.target.value) })} />
    <label htmlFor="alarm-snooze">Snooze duration</label>
    <select id="alarm-snooze" value={settings.snoozeMinutes} onChange={(event) => update({ snoozeMinutes: Number(event.target.value) })}>
      {[5, 7, 10, 15, 20, 30].map((minutes) => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
    </select>
    <div className="alarm-upload-row">
      <label className="button" htmlFor="alarm-custom-file">{hasCustomSound ? 'Replace custom sound' : 'Upload custom sound'}</label>
      <input className="visually-hidden" id="alarm-custom-file" type="file" accept="audio/*" disabled={busy} onChange={(event) => void upload(event)} />
      {hasCustomSound && <button className="button" disabled={busy} onClick={() => void removeCustomSound()}>Remove</button>}
    </div>
    <p className="hint">Supported audio files up to 10 MB. The file stays on this device.</p>
    <button className="button" disabled={busy || alarmActive || (settings.tone === 'custom' && !hasCustomSound)} onClick={() => void preview()}>Test alarm sound</button>

    <h3>Notifications</h3>
    {permission === 'unsupported'
      ? <p className="hint">Notifications are not supported here. The in app alarm will still appear while Check Spot is open.</p>
      : <><p className="hint">Enable notifications to see system notifications when reminders become due while Check Spot is in the background, where supported. They do not guarantee alarm playback when Check Spot is closed.</p>
        <p className="notification-status">Permission: {permission}</p>
        {permission === 'default' && <button className="button" onClick={() => void enableNotifications()}>Enable notifications</button>}
        {permission === 'denied' && <p className="hint">Notifications are blocked in browser settings. You can still use the in app alarm while it is open.</p>}
      </>}
  </div>;
}
