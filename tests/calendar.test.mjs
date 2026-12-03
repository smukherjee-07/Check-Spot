import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { deleteDB } from 'idb';
import { openDatabase } from '../src/db/database.ts';
import { createRepositories } from '../src/db/repositories.ts';
import { createTaskService } from '../src/features/tasks/taskService.ts';
import { calendarMonthDate, calendarMonthDays, localDateKey } from '../src/features/calendar/calendarDates.ts';

const names = new Set();
const dbs = new Set();
after(async () => { for (const db of dbs) db.close(); for (const name of names) await deleteDB(name); });

async function setup() {
  const name = `check-spot-calendar-${crypto.randomUUID()}`; names.add(name);
  const db = await openDatabase(name); dbs.add(db);
  const repos = createRepositories(db);
  await repos.lists.put({ id: 'inbox', name: 'Check Spot' });
  return { db, repos, service: createTaskService(async () => repos) };
}

test('monthly calendar dates are correctly placed and fill whole weeks across year transitions', () => {
  const december = calendarMonthDays(2026, 11);
  assert.equal(december.length, 35);
  assert.deepEqual(december[0].date, new Date(2026, 10, 29));
  assert.equal(december.find((day) => day.inMonth).date.getDate(), 1);
  const february = calendarMonthDays(2027, 1);
  assert.equal(february[0].date.getFullYear(), 2027);
  assert.equal(february.at(-1).date.getMonth(), 2);
  assert.ok([28, 35].includes(february.length));
  const indiaIndependence = calendarMonthDays(1947, 7).find((day) => day.date.getDate() === 15 && day.inMonth);
  assert.equal(new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(indiaIndependence.date), 'Friday');
  assert.equal(calendarMonthDate(47, 7).getFullYear(), 47);
});

test('calendar grouping uses local date parts, including timestamps near UTC boundaries', () => {
  const lateLocal = new Date(2026, 11, 2, 23, 45).getTime();
  const earlyLocal = new Date(2026, 11, 3, 0, 15).getTime();
  assert.equal(localDateKey(new Date(lateLocal)), '2026-12-02');
  assert.equal(localDateKey(new Date(earlyLocal)), '2026-12-03');
});

test('calendar task create, assignment, clear due date, completion, recurrence and reload retain existing records', async () => {
  const { db, repos, service } = await setup();
  const dueAt = new Date(2026, 11, 3).getTime();
  const remindAt = new Date(2026, 11, 2, 18).getTime();
  const calendarTask = await service.create('Calendar created', 'inbox', { dueAt, remindAt });
  const existing = await service.create('Existing task', 'inbox');
  await service.update(existing.id, { dueAt });
  const dayTasks = (await service.listAll()).filter((task) => localDateKey(new Date(task.dueAt)) === '2026-12-03');
  assert.equal(dayTasks.length, 2);
  assert.equal((await service.listAll()).filter((task) => task.id === existing.id).length, 1);
  assert.equal(calendarTask.remindAt, remindAt);
  await service.update(existing.id, { dueAt: null });
  assert.equal((await service.listAll()).find((task) => task.id === existing.id).dueAt, null);
  assert.ok(await repos.tasks.get(existing.id), 'clearing calendar date must not delete task');
  await service.toggleDone(calendarTask.id);
  assert.equal((await service.listAll()).find((task) => task.id === calendarTask.id).done, true);
  await service.toggleDone(calendarTask.id);
  assert.equal((await service.listAll()).find((task) => task.id === calendarTask.id).done, false);
  const recurring = await service.create('Repeat', 'inbox', { dueAt: Date.now() - 86_400_000 });
  await service.update(recurring.id, { recurrence: { n: 1, u: 'day' } });
  const advanced = await service.toggleDone(recurring.id);
  assert.equal(advanced.advanced, true);
  assert.ok(advanced.task.dueAt > Date.now() - 1000);
  db.close();

  const reloadedDb = await openDatabase(db.name); dbs.add(reloadedDb);
  const reloaded = createTaskService(async () => createRepositories(reloadedDb));
  assert.equal((await reloaded.listAll()).length, 3);
  assert.equal((await reloaded.listAll()).find((task) => task.id === calendarTask.id).remindAt, remindAt);
  reloadedDb.close();
});
