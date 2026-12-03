import { useCallback, useEffect, useState } from 'react';
import Sheet from '../components/Sheet';
import ListManager from '../features/lists/components/ListManager';
import ListTabs from '../features/lists/components/ListTabs';
import { useLists } from '../features/lists/hooks/useLists';
import NotesWorkspace from '../features/notes/components/NotesWorkspace';
import type { LegacyTaskRecord } from '../db/schema';
import TaskInput from '../features/tasks/components/TaskInput';
import TaskList from '../features/tasks/components/TaskList';
import type { TaskModel } from '../features/tasks/taskTypes';
import { useTasks } from '../features/tasks/hooks/useTasks';
import { useCalendarTasks } from '../features/calendar/hooks/useCalendarTasks';
import CalendarWorkspace from '../features/calendar/components/CalendarWorkspace';
import { reminderScheduler } from '../features/reminders/reminderRuntime';
import { countdownLabel } from '../features/reminders/reminderScheduler';
import type { ReminderSnapshot } from '../features/reminders/reminderTypes';
import AlarmInterface from '../features/reminders/components/AlarmInterface';
import AlarmSettingsPanel from '../features/reminders/components/AlarmSettingsPanel';
import { alarmEngine } from '../features/reminders/alarmEngine';
import { alarmSettingsService } from '../features/reminders/alarmSettingsService';
import { useRegisterSW } from 'virtual:pwa-register/react';

type Theme = 'auto' | 'light' | 'dark';
type AppView = 'tasks' | 'calendar' | 'notes';
const themes: Theme[] = ['auto', 'light', 'dark'];

function savedTheme(): Theme {
  try {
    const value = window.localStorage.getItem('check-spot-theme');
    return value === 'auto' || value === 'light' || value === 'dark' ? value : 'auto';
  } catch {
    return 'auto';
  }
}

function Icon({ name }: { name: 'sun' | 'moon' | 'gear' }) {
  const shape = {
    sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
    moon: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />,
    gear: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.6a8 8 0 0 1-1.5.9L16 20.7h-2.8l-.3-1.8a8 8 0 0 1-1.6-.9l-1.7.6-1.4-2.4 1.4-1.1a7 7 0 0 1 0-1.8l-1.4-1.1 1.4-2.4 1.7.6a8 8 0 0 1 1.5-.9l.3-1.8H16l.3 1.8a8 8 0 0 1 1.6.9l1.7-.6 1.4 2.4-1.4 1.1a7 7 0 0 1-.2 1.7Z" /></>,
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true">{shape[name]}</svg>;
}

export default function App() {
  const { needRefresh: [updateReady, setUpdateReady], offlineReady: [offlineReady, setOfflineReady], updateServiceWorker } = useRegisterSW({ immediate: true });
  const [theme, setTheme] = useState<Theme>(savedTheme);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [listManagerOpen, setListManagerOpen] = useState(false);
  const [listManagerMode, setListManagerMode] = useState<'manage' | 'create'>('manage');
  const [message, setMessage] = useState<string | null>(null);
  const [view, setView] = useState<AppView>('tasks');
  const [notesTaskContextId, setNotesTaskContextId] = useState<string | null>(null);
  const [notesDirty, setNotesDirty] = useState(false);
  const [focusTaskId, setFocusTaskId] = useState<string | null>(null);
  const [reminders, setReminders] = useState<ReminderSnapshot>(() => reminderScheduler.getSnapshot());
  const lists = useLists();
  const tasks = useTasks(lists.currentListId);
  const calendarTasks = useCalendarTasks();
  const dark = theme === 'dark' || (theme === 'auto' && systemDark);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const closeListManager = useCallback(() => setListManagerOpen(false), []);
  const notify = useCallback((nextMessage: string) => {
    setMessage(nextMessage);
    window.setTimeout(() => setMessage(null), 2400);
  }, []);
  const enableAlarmAudio = useCallback(async () => {
    try {
      const unlocking = alarmEngine.unlockFromUserGesture();
      const settings = await alarmSettingsService.get();
      const sound = settings.tone === 'custom' ? await alarmSettingsService.getCustomSound() : undefined;
      await unlocking;
      await alarmEngine.playFromUserGesture(settings, sound);
      await reminderScheduler.refresh();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : 'Alarm audio could not be started.');
    }
  }, [notify]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const update = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const unlockAudio = () => { void alarmEngine.prepare(); };
    document.addEventListener('pointerdown', unlockAudio, { once: true });
    document.addEventListener('keydown', unlockAudio, { once: true });
    return () => {
      document.removeEventListener('pointerdown', unlockAudio);
      document.removeEventListener('keydown', unlockAudio);
    };
  }, []);

  useEffect(() => {
    const unsubscribe = reminderScheduler.subscribe(setReminders);
    const stop = reminderScheduler.start();
    return () => { unsubscribe(); stop(); };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#000' : '#faf8f5');
    try {
      window.localStorage.setItem('check-spot-theme', theme);
    } catch {
      // Theme selection remains usable when browser storage is unavailable.
    }
  }, [dark, theme]);

  useEffect(() => {
    if (!focusTaskId || view !== 'tasks' || tasks.loading) return;
    const frame = window.requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(focusTaskId)}"]`);
      target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      target?.classList.add('note-task-focus');
      window.setTimeout(() => target?.classList.remove('note-task-focus'), 1400);
      setFocusTaskId(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusTaskId, view, tasks.loading, tasks.tasks]);

  function toggleTheme() {
    setTheme(dark ? 'light' : 'dark');
  }

  async function selectList(id: string) {
    try {
      await lists.select(id);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'List could not be opened.');
    }
  }

  async function deleteList(id: string) {
    try {
      await lists.deleteList(id);
      notify('List deleted. Its tasks moved to the primary list.');
    } catch (error) {
      throw error;
    }
  }

  async function openTaskFromNote(task: LegacyTaskRecord) {
    if (notesDirty && !window.confirm('Leave without saving your note changes?')) return;
    try {
      await lists.select(task.list);
      setNotesTaskContextId(null);
      setNotesDirty(false);
      setView('tasks');
      setFocusTaskId(task.id);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : 'The linked task could not be opened.');
    }
  }

  async function applyUpdate() {
    const taskDraft = document.querySelector<HTMLInputElement>('#in')?.value.trim();
    const hasOpenEditor = document.querySelector('[role="dialog"]') !== null;
    if (notesDirty || reminders.active.length > 0 || taskDraft || hasOpenEditor) {
      notify('Finish or save your current work before updating.');
      return;
    }
    await updateServiceWorker(true);
    setUpdateReady(false);
  }

  function openNotesForTask(task: TaskModel) {
    setNotesTaskContextId(task.id);
    setView('notes');
  }

  function openTasksView() {
    if (notesDirty && !window.confirm('Leave without saving your note changes?')) return;
    setNotesDirty(false);
    setView('tasks');
  }

  function openCalendarView() {
    if (notesDirty && !window.confirm('Leave without saving your note changes?')) return;
    setNotesDirty(false);
    setView('calendar');
  }

  const error = view === 'tasks' ? lists.error ?? tasks.error : null;
  const countdowns = Object.fromEntries(reminders.upcoming.map((reminder) => [
    reminder.task.id,
    countdownLabel(reminder.scheduledAt, reminders.now),
  ]).filter((entry): entry is [string, string] => entry[1] !== null));

  return (
    <div className="app-shell">
      <header>
        <div className="wrap header-content">
          <h1>Check Spot</h1>
          <nav className="primary-navigation" aria-label="Main navigation">
            <button className={`nav-button${view === 'tasks' ? ' selected' : ''}`} aria-current={view === 'tasks' ? 'page' : undefined} onClick={openTasksView}>Tasks</button>
            <button className={`nav-button${view === 'calendar' ? ' selected' : ''}`} aria-current={view === 'calendar' ? 'page' : undefined} onClick={openCalendarView}>Calendar</button>
            <button className={`nav-button${view === 'notes' ? ' selected' : ''}`} aria-current={view === 'notes' ? 'page' : undefined} onClick={() => { setNotesTaskContextId(null); setView('notes'); }}>Notes</button>
          </nav>
          <div className="tools">
            <button className="icon-button" onClick={toggleTheme} aria-label={`Switch to ${dark ? 'light' : 'dark'} theme`}><Icon name={dark ? 'sun' : 'moon'} /></button>
            <button className="icon-button" onClick={() => setSettingsOpen(true)} aria-label="Settings"><Icon name="gear" /></button>
          </div>
        </div>
      </header>

      {(updateReady || offlineReady) && <div className="pwa-notice" role="status" aria-live="polite">
        <span>{updateReady ? 'An update is ready.' : 'Check Spot is ready to use offline.'}</span>
        {updateReady
          ? <button className="text-button" onClick={() => void applyUpdate()}>Update</button>
          : <button className="text-button" onClick={() => setOfflineReady(false)} aria-label="Dismiss offline ready message">Dismiss</button>}
      </div>}

      {view === 'tasks' && <>
        <ListTabs lists={lists.lists} currentListId={lists.currentListId} disabled={lists.loading} onSelect={(id) => void selectList(id)} onCreate={() => { setListManagerMode('create'); setListManagerOpen(true); }} />
        {(error || lists.loading) && <div className={`wrap status-line${error ? ' error' : ''}`} role={error ? 'alert' : 'status'}>{error ?? 'Loading Check Spot…'}</div>}
        <main>
          <div className="wrap task-area">
            <TaskList tasks={tasks.tasks} lists={lists.lists} loading={lists.loading || tasks.loading} onToggle={tasks.toggleDone} onUpdate={tasks.update} onDelete={tasks.deleteTask} onClearCompleted={tasks.clearCompleted} onNotify={notify} onError={notify} onOpenNotes={openNotesForTask} countdowns={countdowns} />
          </div>
        </main>
        <TaskInput disabled={lists.loading || !lists.lists.length} onCreate={tasks.create} />
      </>}

      {view === 'notes' && <main className="notes-main"><div className="wrap notes-main-wrap"><NotesWorkspace contextTaskId={notesTaskContextId} onOpenTask={(task) => void openTaskFromNote(task)} onClearTaskContext={() => setNotesTaskContextId(null)} onDirtyChange={setNotesDirty} /></div></main>}

      {view === 'calendar' && <CalendarWorkspace tasks={calendarTasks.tasks} lists={lists.lists} loading={calendarTasks.loading || lists.loading} taskError={calendarTasks.error} currentListId={lists.currentListId} onCreate={calendarTasks.create} onUpdate={calendarTasks.update} onToggle={calendarTasks.toggleDone} onDelete={calendarTasks.deleteTask} onNotify={notify} onError={notify} />}

      {settingsOpen && <Sheet title="Settings" labelledBy="settings-title" onClose={closeSettings}>
        <h2 id="settings-title">Settings</h2><label>Theme</label>
        <div className="theme-options" role="group" aria-label="Theme preference">
          {themes.map((option) => <button className={`chip${theme === option ? ' on' : ''}`} key={option} onClick={() => setTheme(option)} aria-pressed={theme === option}>{option[0].toUpperCase() + option.slice(1)}</button>)}
        </div>
        <p className="hint">Auto follows your device appearance.</p>
        <h3>Reminders and alarms</h3>
        <p className="hint">Alarms run while Check Spot is open. Overdue reminders are checked when you return. A browser cannot guarantee alarms when the app is closed.</p>
        <AlarmSettingsPanel alarmActive={reminders.active.length > 0} onError={notify} onNotify={notify} />
        <div className="sheet-actions"><button className="button" onClick={() => { closeSettings(); setListManagerMode('manage'); setListManagerOpen(true); }}>Manage lists</button><button className="button primary" onClick={closeSettings}>Done</button></div>
      </Sheet>}

      <ListManager open={listManagerOpen} initialMode={listManagerMode} lists={lists.lists} currentListId={lists.currentListId} primaryListId={lists.primaryListId} onClose={closeListManager} onCreate={lists.create} onRename={lists.rename} onDelete={deleteList} />
      <AlarmInterface reminders={reminders.active} audioError={reminders.audioError} onSnooze={(id) => reminderScheduler.snooze(id)} onDismiss={(id) => reminderScheduler.dismiss(id)} onEnableAudio={enableAlarmAudio} />
      {message && <div className="toast" role="status" aria-live="polite">{message}</div>}
    </div>
  );
}
