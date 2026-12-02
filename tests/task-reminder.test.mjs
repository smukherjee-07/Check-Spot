import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { deleteDB } from 'idb';
import { openDatabase } from '../src/db/database.ts';
import { createRepositories } from '../src/db/repositories.ts';
import { createTaskService } from '../src/features/tasks/taskService.ts';
import { localDateTimeField, reminderCardLabel, timestampFromLocalDateTimeField } from '../src/features/tasks/taskDateFields.ts';
import { parseSmartInput } from '../src/features/smart-input/recognitionService.ts';

const names = new Set();
const dbs = new Set();
after(async () => {
  for (const db of dbs) db.close();
  for (const name of names) await deleteDB(name);
});

test('Smart Input reminder is mapped, displayed separately from due date, and persists after reload', async () => {
  const reference = new Date(2026, 11, 2, 10, 0).getTime();
  const parsed = parseSmartInput('Finish assignment today 6pm', new Date(reference));
  assert.equal(parsed.intent, 'ambiguous');
  assert.equal(parsed.candidateAt, new Date(2026, 11, 2, 18, 0).getTime());
  const name = `check-spot-reminder-${crypto.randomUUID()}`;
  names.add(name);
  let db = await openDatabase(name);
  dbs.add(db);
  const repos = createRepositories(db);
  const service = createTaskService(async () => repos);
  // This is the value submitted after the preview confirms “Use as reminder”.
  const task = await service.create(parsed.suggestedTitle, 'inbox', { dueAt: null, remindAt: parsed.candidateAt });
  assert.equal(task.remindAt, parsed.candidateAt);
  assert.equal(task.dueAt, null);
  assert.equal(reminderCardLabel(task.remindAt, reference), 'Today, 6:00 PM');
  db.close();

  db = await openDatabase(name);
  dbs.add(db);
  const loaded = createTaskService(async () => createRepositories(db));
  const [persisted] = await loaded.list('inbox');
  assert.equal(persisted.remindAt, parsed.candidateAt);
  assert.equal(persisted.dueAt, null);
  db.close();
});

test('reminder editor prefill uses local date and time and unchanged save preserves original timestamp exactly', () => {
  const original = new Date(2026, 11, 2, 18, 0, 37, 421).getTime();
  const fieldValue = localDateTimeField(original);
  assert.equal(fieldValue, '2026-12-02T18:00');
  assert.equal(timestampFromLocalDateTimeField(fieldValue, original), original);
  assert.equal(timestampFromLocalDateTimeField('2026-12-02T18:05', original), new Date(2026, 11, 2, 18, 5).getTime());
});

test('tasks without reminders keep an empty default selection and clearing removes only reminder', async () => {
  assert.equal(localDateTimeField(null), '');
  assert.equal(timestampFromLocalDateTimeField('', null), null);
  const name = `check-spot-reminder-clear-${crypto.randomUUID()}`;
  names.add(name);
  const db = await openDatabase(name);
  dbs.add(db);
  const repos = createRepositories(db);
  const service = createTaskService(async () => repos);
  const due = new Date(2026, 11, 3, 0, 0).getTime();
  const reminder = new Date(2026, 11, 2, 18, 0).getTime();
  const task = await service.create('Separate schedule fields', 'inbox', { dueAt: due, remindAt: reminder });
  const editedReminder = reminder + 30 * 60_000;
  await service.update(task.id, { remindAt: editedReminder });
  assert.equal((await service.list('inbox'))[0].remindAt, editedReminder);
  await service.update(task.id, { remindAt: null });
  const updated = (await service.list('inbox'))[0];
  assert.equal(updated.remindAt, null);
  assert.equal(updated.dueAt, due);
  assert.deepEqual(await repos.tasks.get(task.id).then((record) => ({ due: record.due, remind: record.remind })), { due, remind: null });
  db.close();
});


