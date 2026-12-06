import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { deleteDB } from 'idb';
import { openDatabase } from '../src/db/database.ts';
import { createRepositories } from '../src/db/repositories.ts';
import { createAlarmSettingsService } from '../src/features/reminders/alarmSettingsService.ts';
import { AlarmEngine } from '../src/features/reminders/alarmEngine.ts';
import { countdownLabel, ReminderScheduler } from '../src/features/reminders/reminderScheduler.ts';
import { notificationSupport, notifyReminder, requestNotificationPermission } from '../src/features/reminders/notificationService.ts';

const names = new Set();
const dbs = new Set();
after(async () => {
  for (const db of dbs) db.close();
  for (const name of names) await deleteDB(name);
});

function installLifecycleMocks() {
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const fakeWindow = new EventTarget();
  fakeWindow.setTimeout = setTimeout;
  fakeWindow.clearTimeout = clearTimeout;
  const fakeDocument = new EventTarget();
  Object.defineProperty(fakeDocument, 'hidden', { value: false, configurable: true });
  globalThis.window = fakeWindow;
  globalThis.document = fakeDocument;
  return () => {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  };
}

function task(id, remindAt, extra = {}) {
  return { id, title: `Task ${id}`, listId: 'inbox', done: false, priority: 0, createdAt: 1, dueAt: null, remindAt, recurrence: null, doneAt: null, ...extra };
}

function schedulerFixture(seedTasks = [], seedStates = {}) {
  const restore = installLifecycleMocks();
  let now = 1_000_000;
  let tasks = [...seedTasks];
  let states = structuredClone(seedStates);
  let playing = false;
  let playCalls = 0;
  let stopCalls = 0;
  let listRequests = 0;
  const notifications = [];
  const nativeSyncs = [];
  const timers = new Map();
  let timerId = 0;
  const scheduler = new ReminderScheduler({
    listTasks: async () => { listRequests += 1; return tasks; },
    getStates: async () => structuredClone(states),
    saveStates: async (next) => { states = structuredClone(next); },
    getSettings: async () => ({ tone: 'classic', volume: 0.5, snoozeMinutes: 5 }),
    getCustomSound: async () => undefined,
    playAlarm: async () => { playing = true; playCalls += 1; },
    isPlaying: () => playing,
    stopAlarm: () => { if (playing) stopCalls += 1; playing = false; },
    notify: (item) => { notifications.push(item.id); return true; },
    syncNativeReminders: async (reminders) => { nativeSyncs.push(structuredClone(reminders)); },
    now: () => now,
    setTimer: (callback, delay) => { const id = ++timerId; timers.set(id, { callback, delay }); return id; },
    clearTimer: (id) => timers.delete(id),
  });
  const stop = scheduler.start();
  return {
    scheduler,
    setNow: (value) => { now = value; },
    get now() { return now; },
    setTasks: (value) => { tasks = value; },
    get states() { return states; },
    get playing() { return playing; },
    get playCalls() { return playCalls; },
    get stopCalls() { return stopCalls; },
    get listRequests() { return listRequests; },
    window: globalThis.window,
    document: globalThis.document,
    notifications,
    nativeSyncs,
    timers,
    cleanup: () => { stop(); restore(); },
  };
}

test('countdown uses nonnegative appropriate units and excludes elapsed reminders', () => {
  const now = 1_000_000;
  assert.equal(countdownLabel(now + 1, now), 'in 1 min');
  assert.equal(countdownLabel(now + 90 * 60_000, now), 'in 1 hr 30 min');
  assert.equal(countdownLabel(now + 26 * 60 * 60_000, now), 'in 1 day 2 hr');
  assert.equal(countdownLabel(now, now), null);
  assert.equal(countdownLabel(now - 10, now), null);
});

test('scheduler ignores dueAt, schedules a future remindAt once, and prevents duplicate alarm and notification', async () => {
  const fixture = schedulerFixture([
    task('deadline-only', null, { dueAt: 900_000 }),
    task('future', 1_060_000),
  ]);
  try {
    await fixture.scheduler.refresh();
    assert.equal(fixture.scheduler.getSnapshot().active.length, 0);
    assert.deepEqual(fixture.scheduler.getSnapshot().upcoming.map((item) => item.task.id), ['future']);
    fixture.setNow(1_060_000);
    await fixture.scheduler.refresh();
    await fixture.scheduler.refresh();
    assert.deepEqual(fixture.scheduler.getSnapshot().active.map((item) => item.task.id), ['future']);
    assert.equal(fixture.playCalls, 1);
    assert.deepEqual(fixture.notifications, ['future']);
    assert.equal(fixture.states.future.notified, true);
  } finally { fixture.cleanup(); }
});

test('native reminder registration remains active after the frontend has notified', async () => {
  const fixture = schedulerFixture([task('both-channels', 1_060_000)]);
  try {
    await fixture.scheduler.refresh();
    fixture.setNow(1_060_000);
    await fixture.scheduler.refresh();
    assert.deepEqual(fixture.notifications, ['both-channels']);
    assert.deepEqual(fixture.nativeSyncs.at(-1), [{
      taskId: 'both-channels',
      title: 'Task both-channels',
      reminderAt: 1_060_000,
      scheduledAt: 1_060_000,
    }]);
  } finally { fixture.cleanup(); }
});

test('overdue reminders reconcile on resume and dismissals persist across a scheduler restart', async () => {
  const fixture = schedulerFixture([task('late', 900_000)]);
  try {
    await fixture.scheduler.refresh();
    assert.equal(fixture.scheduler.getSnapshot().active.length, 1);
    await fixture.scheduler.dismiss('late');
    assert.equal(fixture.scheduler.getSnapshot().active.length, 0);
    assert.equal(fixture.states.late.dismissed, true);
    await fixture.scheduler.refresh();
    assert.equal(fixture.playCalls, 1);
    assert.deepEqual(fixture.notifications, ['late']);
  } finally { fixture.cleanup(); }

  const restarted = schedulerFixture([task('late', 900_000)], fixture.states);
  try {
    await restarted.scheduler.refresh();
    assert.equal(restarted.scheduler.getSnapshot().active.length, 0);
    assert.equal(restarted.playCalls, 0);
  } finally { restarted.cleanup(); }
});

test('completion, deletion, reminder edits, and recurring timestamp advances reconcile safely', async () => {
  const fixture = schedulerFixture([task('changing', 900_000), task('deleted', 900_000)]);
  try {
    await fixture.scheduler.refresh();
    assert.equal(fixture.scheduler.getSnapshot().active.length, 2);
    fixture.setTasks([task('changing', 2_000_000, { done: true, recurrence: { n: 1, u: 'day' } })]);
    await fixture.scheduler.refresh();
    assert.equal(fixture.scheduler.getSnapshot().active.length, 0);
    assert.deepEqual(Object.keys(fixture.states), []);

    fixture.setTasks([task('changing', 900_000)]);
    await fixture.scheduler.refresh();
    await fixture.scheduler.dismiss('changing');
    fixture.setTasks([task('changing', 1_500_000)]);
    await fixture.scheduler.refresh();
    assert.equal(fixture.states.changing.dismissed, undefined);
    assert.deepEqual(fixture.scheduler.getSnapshot().upcoming.map((item) => item.scheduledAt), [1_500_000]);
    fixture.setTasks([task('changing', 1_500_000, { done: true })]);
    await fixture.scheduler.refresh();
    assert.equal(fixture.scheduler.getSnapshot().upcoming.length, 0);
  } finally { fixture.cleanup(); }
});

test('snooze reschedules a due reminder and dismiss prevents it from immediately ringing again', async () => {
  const fixture = schedulerFixture([task('snoozed', 900_000)]);
  try {
    await fixture.scheduler.refresh();
    await fixture.scheduler.snooze('snoozed');
    assert.equal(fixture.scheduler.getSnapshot().active.length, 0);
    assert.equal(fixture.states.snoozed.snoozeUntil, fixture.now + 5 * 60_000);
    assert.equal(fixture.scheduler.getSnapshot().upcoming[0].snoozedUntil, fixture.now + 5 * 60_000);
    fixture.setNow(fixture.now + 5 * 60_000);
    await fixture.scheduler.refresh();
    assert.equal(fixture.scheduler.getSnapshot().active.length, 1);
    await fixture.scheduler.dismiss('snoozed');
    assert.equal(fixture.scheduler.getSnapshot().active.length, 0);
    assert.equal(fixture.playCalls, 2);
    assert.ok(fixture.stopCalls >= 2);
  } finally { fixture.cleanup(); }
});

test('simultaneous reminders share one alarm player and can be dismissed independently', async () => {
  const fixture = schedulerFixture([task('one', 900_000), task('two', 900_000)]);
  try {
    await fixture.scheduler.refresh();
    assert.deepEqual(fixture.scheduler.getSnapshot().active.map((item) => item.task.id), ['one', 'two']);
    assert.equal(fixture.playCalls, 1);
    assert.deepEqual(fixture.notifications.sort(), ['one', 'two']);
    await fixture.scheduler.dismiss('one');
    assert.deepEqual(fixture.scheduler.getSnapshot().active.map((item) => item.task.id), ['two']);
    assert.equal(fixture.playing, true);
    await fixture.scheduler.dismiss('two');
    assert.equal(fixture.scheduler.getSnapshot().active.length, 0);
    assert.equal(fixture.playing, false);
  } finally { fixture.cleanup(); }
});

test('inactive tabs reconcile overdue reminders when visibility returns', async () => {
  const fixture = schedulerFixture([task('resume', 1_020_000)]);
  try {
    await fixture.scheduler.refresh();
    Object.defineProperty(globalThis.document, 'hidden', { value: true, configurable: true });
    fixture.setNow(1_030_000);
    document.dispatchEvent(new Event('visibilitychange'));
    await fixture.scheduler.refresh();
    assert.equal(fixture.scheduler.getSnapshot().active.length, 0);
    assert.deepEqual(fixture.notifications, ['resume']);
    Object.defineProperty(globalThis.document, 'hidden', { value: false, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await fixture.scheduler.refresh();
    assert.equal(fixture.scheduler.getSnapshot().active.length, 1);
    assert.equal(fixture.notifications.length, 1);
  } finally { fixture.cleanup(); }
});

test('scheduler stop clears its shared timer and removes lifecycle listeners', async () => {
  const fixture = schedulerFixture([task('cleanup', 1_200_000)]);
  await fixture.scheduler.refresh();
  assert.equal(fixture.timers.size, 1);
  const requests = fixture.listRequests;
  fixture.cleanup();
  assert.equal(fixture.timers.size, 0);
  fixture.document.dispatchEvent(new Event('visibilitychange'));
  fixture.window.dispatchEvent(new Event('focus'));
  await Promise.resolve();
  assert.equal(fixture.listRequests, requests);
});

test('native sync error is not cleared by end-of-reconcile onError(null)', async () => {
  const restore = installLifecycleMocks();
  let now = 1_000_000;
  let tasks = [task('fail-sync', 900_000)];
  let states = {};
  const onErrorCalls = [];
  const scheduler = new ReminderScheduler({
    listTasks: async () => tasks,
    getStates: async () => structuredClone(states),
    saveStates: async (next) => { states = structuredClone(next); },
    getSettings: async () => ({ tone: 'classic', volume: 0.5, snoozeMinutes: 5 }),
    getCustomSound: async () => undefined,
    playAlarm: async () => {},
    isPlaying: () => false,
    stopAlarm: () => {},
    notify: (item) => { return true; },
    syncNativeReminders: async () => { throw new Error('IPC bridge unavailable'); },
    onError: (message) => { onErrorCalls.push(message); },
    now: () => now,
    setTimer: (callback, delay) => { const id = setTimeout(callback, delay); return id; },
    clearTimer: (id) => clearTimeout(id),
  });
  const stop = scheduler.start();
  try {
    await scheduler.refresh();
    assert.ok(onErrorCalls.some((msg) => msg === 'IPC bridge unavailable'), 'sync error should be reported');
    assert.ok(!onErrorCalls.includes(null), 'onError(null) should not clear sync error');
  } finally {
    stop();
    restore();
  }
});

test('audio settings preserve legacy kv fields and custom sound Blobs through replace and remove', async () => {
  const name = `todo-db-audio-${crypto.randomUUID()}`;
  names.add(name);
  const db = await openDatabase(name);
  dbs.add(db);
  const repos = createRepositories(db);
  const service = createAlarmSettingsService(async () => repos);
  await repos.settings.put('settings', { theme: 'dark', extraLegacy: 'preserve', sound: 'soft', vol: 0.3, snooze: 8 });
  const saved = await service.save({ tone: 'siren', volume: 0.8, snoozeMinutes: 10 });
  assert.deepEqual(saved, { tone: 'siren', volume: 0.8, snoozeMinutes: 10 });
  assert.deepEqual(await repos.settings.get('settings'), { theme: 'dark', extraLegacy: 'preserve', sound: 'siren', vol: 0.8, snooze: 10 });
  const oldBlob = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/wav' });
  const replacement = new Blob([new Uint8Array([4, 5, 6])], { type: 'audio/ogg' });
  await service.saveCustomSound(oldBlob);
  await service.saveCustomSound(replacement);
  assert.equal((await service.getCustomSound()).type, 'audio/ogg');
  await service.removeCustomSound();
  assert.equal(await service.getCustomSound(), undefined);
});

class MockParam {
  value = 0;
  setValueAtTime(value) { this.value = value; }
  setTargetAtTime(value) { this.value = value; }
  exponentialRampToValueAtTime(value) { this.value = value; }
  linearRampToValueAtTime(value) { this.value = value; }
}
class MockNode {
  onended = null;
  stopped = false;
  connect() { return this; }
  disconnect() {}
  start() {}
  stop() { this.stopped = true; }
}
class MockAudioContext {
  static instances = [];
  static failDecode = false;
  static resumeAllowed = true;
  state = 'suspended';
  currentTime = 1;
  destination = new MockNode();
  sources = [];
  constructor() { MockAudioContext.instances.push(this); }
  createGain() { const node = new MockNode(); node.gain = new MockParam(); return node; }
  createOscillator() { const node = new MockNode(); node.frequency = new MockParam(); this.sources.push(node); return node; }
  createBufferSource() { const node = new MockNode(); this.sources.push(node); return node; }
  async resume() { if (MockAudioContext.resumeAllowed) this.state = 'running'; }
  async close() { this.state = 'closed'; }
  async decodeAudioData() { if (MockAudioContext.failDecode) throw new Error('decode failed'); return { duration: 1 }; }
}

test('alarm engine reuses one AudioContext, plays built in and custom audio, and releases sources', async () => {
  const previousWindow = globalThis.window;
  globalThis.window = { AudioContext: MockAudioContext, setTimeout, clearTimeout };
  MockAudioContext.instances = [];
  MockAudioContext.failDecode = false;
  MockAudioContext.resumeAllowed = true;
  const engine = new AlarmEngine();
  try {
    await engine.play({ tone: 'classic', volume: 0.4, snoozeMinutes: 5 });
    assert.equal(engine.isPlaying(), true);
    const context = MockAudioContext.instances[0];
    assert.equal(context.sources.length, 2);
    engine.setVolume(0.8);
    engine.stop();
    assert.ok(context.sources.every((source) => source.stopped));
    await engine.play({ tone: 'custom', volume: 0.5, snoozeMinutes: 5 }, new Blob(['valid'], { type: 'audio/wav' }));
    assert.equal(MockAudioContext.instances.length, 1);
    assert.equal(context.sources.length, 3);
    await engine.validateCustomSound(new Blob(['valid'], { type: 'audio/wav' }));
    MockAudioContext.failDecode = true;
    await assert.rejects(engine.validateCustomSound(new Blob(['bad'], { type: 'audio/wav' })), /could not be decoded/);
    engine.stop();
    await engine.dispose();
    assert.equal(context.state, 'closed');
  } finally {
    await engine.dispose();
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  }
});

test('alarm engine reports autoplay blocking and can resume playback from an explicit user gesture', async () => {
  const previousWindow = globalThis.window;
  globalThis.window = { AudioContext: MockAudioContext, setTimeout, clearTimeout };
  MockAudioContext.instances = [];
  MockAudioContext.resumeAllowed = false;
  const engine = new AlarmEngine();
  try {
    await assert.rejects(engine.play({ tone: 'digital', volume: 0.5, snoozeMinutes: 5 }), /paused by the browser/);
    assert.equal(engine.isPlaying(), false);
    MockAudioContext.resumeAllowed = true;
    await engine.playFromUserGesture({ tone: 'digital', volume: 0.5, snoozeMinutes: 5 });
    assert.equal(engine.isPlaying(), true);
    assert.equal(engine.isReady(), true);
    engine.stop();
  } finally {
    await engine.dispose();
    MockAudioContext.resumeAllowed = true;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  }
});

test('notification permission is queried and requested only when the explicit request method is called', async () => {
  const previousWindow = globalThis.window;
  const previousNotification = globalThis.Notification;
  let requested = 0;
  const sent = [];
  class MockNotification {
    static permission = 'default';
    static async requestPermission() { requested += 1; this.permission = 'granted'; return this.permission; }
    constructor(title, options) { this.title = title; this.options = options; sent.push(this); }
    close() {}
  }
  globalThis.Notification = MockNotification;
  globalThis.window = Object.assign(new EventTarget(), { focus() {}, Notification: MockNotification });
  try {
    assert.equal(notificationSupport(), 'default');
    assert.equal(requested, 0);
    assert.equal(await requestNotificationPermission(), 'granted');
    assert.equal(requested, 1);
    assert.equal(notifyReminder(task('notify', 55), 55), true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].options.tag, 'checkspot-notify-55');
    MockNotification.permission = 'denied';
    assert.equal(notificationSupport(), 'denied');
    assert.equal(await requestNotificationPermission(), 'denied');
    assert.equal(notifyReminder(task('blocked', 56), 56), false);
    assert.equal(requested, 1);
  } finally {
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
    if (previousNotification === undefined) delete globalThis.Notification; else globalThis.Notification = previousNotification;
  }
});
