import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import 'fake-indexeddb/auto';
import { deleteDB } from 'idb';
import { openDatabase } from '../src/db/database.ts';
import { createRepositories } from '../src/db/repositories.ts';
import { createTaskService } from '../src/features/tasks/taskService.ts';
import { categorizeActiveTasks, localTaskDateKey, nextLocalMidnight } from '../src/features/tasks/taskCategories.ts';

const dbs = new Set();
const dbNames = new Set();
after(async () => { for (const db of dbs) db.close(); for (const name of dbNames) await deleteDB(name); });

function task(id, dueAt, listId = 'inbox', done = false) {
  return { id, title: id, listId, done, priority: 0, createdAt: Number(id.replace(/\D/g, '')) || 0, dueAt, remindAt: null, recurrence: null, doneAt: null };
}

test('categorises overdue, today, future, undated, and completed tasks exactly once', () => {
  const now = new Date(2026, 11, 3, 12).getTime();
  const groups = categorizeActiveTasks([
    task('yesterday', new Date(2026, 11, 2, 23, 59).getTime()),
    task('today', new Date(2026, 11, 3, 0, 1).getTime()),
    task('tomorrow', new Date(2026, 11, 4, 0, 0).getTime()),
    task('none', null),
    task('complete', now, 'inbox', true),
  ], now);
  assert.deepEqual(groups.previous.map((item) => item.id), ['yesterday']);
  assert.deepEqual(groups.today.map((item) => item.id), ['today']);
  assert.deepEqual(groups.later.map((item) => item.id), ['tomorrow']);
  assert.deepEqual(groups.noDueDate.map((item) => item.id), ['none']);
  assert.equal(Object.values(groups).flat().length, 4);
});

test('local calendar boundaries are independent of elapsed 24-hour duration', () => {
  const beforeMidnight = new Date(2026, 11, 3, 23, 59, 59).getTime();
  const afterMidnight = new Date(2026, 11, 4, 0, 0, 1).getTime();
  assert.equal(localTaskDateKey(beforeMidnight), '2026-12-03');
  assert.equal(localTaskDateKey(afterMidnight), '2026-12-04');
  const now = new Date(2026, 11, 3, 23, 59, 59);
  assert.equal(nextLocalMidnight(now), new Date(2026, 11, 4, 0, 0, 0).getTime());
  const groupsBefore = categorizeActiveTasks([task('day-boundary', afterMidnight)], now.getTime());
  const groupsAfter = categorizeActiveTasks([task('day-boundary', afterMidnight)], now.getTime() + 2_000);
  assert.equal(groupsBefore.later.length, 1);
  assert.equal(groupsAfter.today.length, 1);
});

test('same task moves categories after midnight and when loaded again after reopening', () => {
  const due = new Date(2026, 11, 3, 10).getTime();
  const record = task('persisted', due);
  const beforeClose = categorizeActiveTasks([record], new Date(2026, 11, 3, 23, 59).getTime());
  const afterRollover = categorizeActiveTasks([record], new Date(2026, 11, 4, 0, 1).getTime());
  const afterReopen = categorizeActiveTasks([{ ...record }], new Date(2026, 11, 4, 0, 1).getTime());
  assert.equal(beforeClose.today[0].id, 'persisted');
  assert.equal(afterRollover.previous[0].id, 'persisted');
  assert.equal(afterReopen.previous[0].dueAt, due);
});

test('category selection respects the supplied current-list task set', () => {
  const now = new Date(2026, 11, 3, 12).getTime();
  const selectedList = [task('visible', now, 'list-a')];
  const otherListTask = task('hidden', new Date(2026, 11, 2).getTime(), 'list-b');
  const groups = categorizeActiveTasks(selectedList, now);
  assert.equal(Object.values(groups).flat().some((item) => item.id === otherListTask.id), false);
});

test('editing a due date moves the same task between categories and keeps its reminder for Calendar', async () => {
  const name = `check-spot-categories-${crypto.randomUUID()}`;
  dbNames.add(name);
  const db = await openDatabase(name); dbs.add(db);
  const repos = createRepositories(db);
  await repos.lists.put({ id: 'inbox', name: 'Check Spot' });
  await repos.lists.put({ id: 'work', name: 'Work' });
  const service = createTaskService(async () => repos);
  const now = new Date(2026, 11, 3, 12).getTime();
  const reminder = new Date(2026, 11, 3, 18).getTime();
  const created = await service.create('Move sections', 'inbox', { dueAt: now, remindAt: reminder });
  const afterEdit = await service.update(created.id, { dueAt: new Date(2026, 11, 2).getTime() });
  const taskList = await service.list('inbox');
  const calendarView = await service.listAll();
  const groups = categorizeActiveTasks(taskList, now);
  assert.equal(groups.previous[0].id, created.id);
  assert.equal(afterEdit.remindAt, reminder);
  assert.equal(calendarView.filter((item) => item.id === created.id).length, 1);
  assert.equal(calendarView.find((item) => item.id === created.id).dueAt, afterEdit.dueAt);
  assert.equal((await service.list('work')).length, 0);
  db.close();
});
