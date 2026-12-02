import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { deleteDB } from 'idb';
import { openDatabase } from '../src/db/database.ts';
import { createRepositories } from '../src/db/repositories.ts';
import { createTaskService, fromLegacyTask } from '../src/features/tasks/taskService.ts';
import { advanceLegacyOccurrence, isLegacyRecurrence } from '../src/features/tasks/taskTypes.ts';
import { createListService } from '../src/features/lists/listService.ts';

const names = new Set();
const dbs = new Set();
async function fixture(label) {
  const name = `check-spot-phase3-${label}-${crypto.randomUUID()}`;
  names.add(name);
  const db = await openDatabase(name);
  dbs.add(db);
  const repos = createRepositories(db);
  return { db, repos, tasks: createTaskService(async () => repos), lists: createListService(async () => repos) };
}
after(async () => {
  for (const db of dbs) db.close();
  for (const name of names) await deleteDB(name);
});

test('legacy records map for the UI and preserve unknown fields during edits', async () => {
  const { db, repos, tasks } = await fixture('mapping');
  const legacy = {
    id: 'legacy-task', title: 'Old title', list: 'inbox', done: false,
    pri: 1, created: 123, due: 456, remind: 789, rep: { opaque: true },
    doneAt: null, customLegacyField: { keep: 'verbatim' },
  };
  await repos.tasks.put(legacy);
  const model = fromLegacyTask(legacy);
  assert.deepEqual(model, {
    id: 'legacy-task', title: 'Old title', listId: 'inbox', done: false,
    priority: 1, createdAt: 123, dueAt: 456, remindAt: 789,
    recurrence: { opaque: true }, doneAt: null,
  });
  await tasks.update(legacy.id, { title: 'New title', priority: 0, dueAt: null });
  assert.deepEqual(await repos.tasks.get(legacy.id), {
    ...legacy, title: 'New title', pri: 0, due: null,
  });
  db.close();
});

test('task create, update, completion, deletion, completed clearing, and reopen persistence', async () => {
  const { db, repos, tasks } = await fixture('task-crud');
  await repos.lists.put({ id: 'inbox', name: 'Check Spot' });
  const first = await tasks.create('  First task  ', 'inbox');
  assert.equal(first.title, 'First task');
  assert.equal(first.done, false);
  await tasks.update(first.id, { title: 'Edited task', priority: 2, dueAt: 99, remindAt: 100 });
  assert.equal((await tasks.list('inbox'))[0].title, 'Edited task');
  assert.equal((await tasks.list('inbox'))[0].priority, 2);
  const toggled = await tasks.toggleDone(first.id);
  assert.equal(toggled.task.done, true);
  assert.equal(toggled.advanced, false);
  const second = await tasks.create('Second task', 'inbox');
  await tasks.toggleDone(second.id);
  assert.equal(await tasks.clearCompleted('inbox'), 2);
  assert.deepEqual(await tasks.list('inbox'), []);
  await tasks.delete(second.id).then(() => assert.fail('deleting missing task should fail'))
    .catch((error) => assert.match(error.message, /no longer exists/));
  db.close();

  const reopened = await openDatabase(db.name);
  dbs.add(reopened);
  assert.deepEqual(await createRepositories(reopened).tasks.getAll(), []);
  reopened.close();
});

test('lists create, rename, persist selection, move tasks on delete, and protect the primary list', async () => {
  const { db, repos, lists, tasks } = await fixture('list-crud');
  assert.deepEqual(await lists.load(), { lists: [{ id: 'inbox', name: 'Check Spot' }], currentListId: 'inbox', primaryListId: 'inbox' });
  const project = await lists.create('Projects');
  const task = await tasks.create('Keep me', project.id);
  const renamed = await lists.rename(project.id, 'Work');
  assert.equal(renamed.name, 'Work');
  assert.equal(await repos.settings.getCurrentList(), project.id);
  await assert.rejects(lists.delete('inbox'), /primary list/);
  assert.equal(await lists.delete(project.id), 'inbox');
  assert.equal((await repos.tasks.get(task.id)).list, 'inbox');
  assert.equal(await repos.lists.get(project.id), undefined);
  db.close();
});

test('documented recurrence rules are validated and advance the same task without duplicating it', async () => {
  const { db, repos, tasks } = await fixture('recurrence');
  await repos.lists.put({ id: 'inbox', name: 'Check Spot' });
  const monthly = { n: 1, u: 'month' };
  assert.equal(isLegacyRecurrence(monthly), true);
  assert.equal(isLegacyRecurrence({ oldFormat: '??' }), false);
  const jan31 = new Date(2024, 0, 31, 9, 0, 0, 0).getTime();
  const rolled = new Date(jan31);
  rolled.setMonth(rolled.getMonth() + 1);
  assert.equal(advanceLegacyOccurrence(jan31, monthly, jan31), rolled.getTime());

  const weekly = { n: 1, u: 'week', days: [1, 3] };
  const friday = new Date(2024, 0, 5, 9, 0, 0, 0).getTime();
  const nextMonday = new Date(2024, 0, 8, 9, 0, 0, 0).getTime();
  assert.equal(advanceLegacyOccurrence(friday, weekly, friday), nextMonday);

  const due = Date.now() - 5_000;
  const record = { id: 'repeat', title: 'Weekly', list: 'inbox', done: false, created: due, due, rep: { n: 1, u: 'day' }, opaque: 'survive' };
  await repos.tasks.put(record);
  const result = await tasks.toggleDone('repeat');
  assert.equal(result.advanced, true);
  assert.equal(result.task.done, false);
  assert.ok(result.task.dueAt > Date.now() - 1000);
  assert.equal((await repos.tasks.getAll()).length, 1);
  assert.equal((await repos.tasks.get('repeat')).opaque, 'survive');

  const unknown = { id: 'unknown', title: 'Unknown rule', list: 'inbox', done: false, created: 1, due: null, remind: null, rep: { legacyMystery: 8 } };
  await repos.tasks.put(unknown);
  await tasks.update('unknown', { title: 'Still opaque' });
  await tasks.toggleDone('unknown');
  assert.deepEqual((await repos.tasks.get('unknown')).rep, unknown.rep);
  assert.equal((await repos.tasks.get('unknown')).done, true);
  db.close();
});

test('task creation service stores confirmed due and reminder timestamps while preserving manual task creation', async () => {
  const { db, repos, tasks } = await fixture('confirmed-times');
  const manual = await tasks.create('Manual task', 'inbox');
  const scheduled = await tasks.create('Scheduled task', 'inbox', { dueAt: 1000, remindAt: 700 });
  const manualRecord = await repos.tasks.get(manual.id);
  const scheduledRecord = await repos.tasks.get(scheduled.id);
  assert.equal(Object.hasOwn(manualRecord, 'due'), false);
  assert.equal(Object.hasOwn(manualRecord, 'remind'), false);
  assert.equal(scheduledRecord.due, 1000);
  assert.equal(scheduledRecord.remind, 700);
  db.close();

  const reopened = await openDatabase(db.name);
  dbs.add(reopened);
  const stored = createRepositories(reopened);
  assert.equal((await stored.tasks.get(scheduled.id)).due, 1000);
  assert.equal((await stored.tasks.get(scheduled.id)).remind, 700);
  reopened.close();
});
