import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { deleteDB, openDB } from 'idb';
import { DATABASE_NAME, DATABASE_VERSION, openDatabase } from '../src/db/database.ts';
import { createRepositories } from '../src/db/repositories.ts';

const testDatabases = new Set();
const openConnections = new Set();

function trackDatabase(db) {
  openConnections.add(db);
  return db;
}

function testName(label) {
  const name = `${DATABASE_NAME}-test-${label}-${crypto.randomUUID()}`;
  testDatabases.add(name);
  return name;
}

after(async () => {
  for (const db of openConnections) db.close();
  for (const name of testDatabases) await deleteDB(name);
});

test('initializes the documented legacy stores and additive Phase 2 stores', async () => {
  const name = testName('fresh');
  const db = trackDatabase(await openDatabase(name));

  assert.equal(db.version, DATABASE_VERSION);
  assert.deepEqual(Array.from(db.objectStoreNames).sort(), [
    'kv', 'lists', 'notes', 'syncChanges', 'taskNotes', 'tasks',
  ]);
  assert.equal(db.transaction('tasks').objectStore('tasks').keyPath, 'id');
  assert.equal(db.transaction('lists').objectStore('lists').keyPath, 'id');
  assert.equal(db.transaction('kv').objectStore('kv').keyPath, null);
  assert.equal(db.transaction('notes').objectStore('notes').keyPath, 'id');
  assert.deepEqual(db.transaction('taskNotes').objectStore('taskNotes').keyPath, ['taskId', 'noteId']);

  db.close();
});

test('upgrades a documented v1 todo-db without changing legacy records or Blob data', async () => {
  const name = testName('legacy-upgrade');
  const legacyTask = {
    id: 'task-legacy-1',
    title: 'Keep this task',
    list: 'inbox',
    done: false,
    pri: 1,
    created: 1700000000000,
    due: null,
    remind: 1700000030000,
    rep: 'opaque legacy recurrence value',
    doneAt: null,
  };
  const legacyList = { id: 'inbox', name: 'Todo' };
  const legacySettings = { theme: 'dark', sound: 'classic', vol: 0.6, snooze: 7, customName: '' };
  const soundBytes = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]);
  const soundBlob = new Blob([soundBytes], { type: 'audio/wav' });

  const oldDb = await openDB(name, 1, {
    upgrade(db) {
      db.createObjectStore('tasks', { keyPath: 'id' });
      db.createObjectStore('lists', { keyPath: 'id' });
      db.createObjectStore('kv');
    },
  });
  const seed = oldDb.transaction(['tasks', 'lists', 'kv'], 'readwrite');
  await Promise.all([
    seed.objectStore('tasks').put(legacyTask),
    seed.objectStore('lists').put(legacyList),
    seed.objectStore('kv').put(legacySettings, 'settings'),
    seed.objectStore('kv').put('inbox', 'cur'),
    seed.objectStore('kv').put(soundBlob, 'customSound'),
  ]);
  await seed.done;
  oldDb.close();

  const db = trackDatabase(await openDatabase(name));
  const repositories = createRepositories(db);
  assert.equal(db.version, DATABASE_VERSION);
  assert.deepEqual(await repositories.tasks.get(legacyTask.id), legacyTask);
  assert.deepEqual(await repositories.lists.get(legacyList.id), legacyList);
  assert.deepEqual(await repositories.settings.get('settings'), legacySettings);
  assert.equal(await repositories.settings.getCurrentList(), 'inbox');
  const restoredSound = await repositories.settings.getCustomSound();
  assert.ok(restoredSound instanceof Blob);
  assert.equal(restoredSound.type, soundBlob.type);
  assert.deepEqual(new Uint8Array(await restoredSound.arrayBuffer()), soundBytes);
  assert.deepEqual(await repositories.syncChanges.getAll(), []);

  db.close();
});

test('repository CRUD, relationships, soft note deletion, and outbox writes are transactional', async () => {
  const db = trackDatabase(await openDatabase(testName('repositories')));
  const repositories = createRepositories(db);
  const taskOne = { id: 'task-one', title: 'One', list: 'inbox', done: false, created: 1 };
  const taskTwo = { id: 'task-two', title: 'Two', list: 'inbox', done: false, created: 2 };

  await repositories.lists.put({ id: 'inbox', name: 'Inbox' });
  assert.deepEqual(await repositories.lists.getAll(), [{ id: 'inbox', name: 'Inbox' }]);
  await repositories.tasks.put(taskOne);
  await repositories.tasks.put(taskTwo);
  assert.deepEqual(await repositories.tasks.getByList('inbox'), [taskOne, taskTwo]);

  const noteOne = await repositories.notes.create('First note', 'Independent note text', 10);
  const noteTwo = await repositories.notes.create('Second note', '', 11);
  assert.equal(noteOne.createdAt, 10);
  assert.equal(noteOne.updatedAt, 10);
  assert.equal(noteOne.deletedAt, null);
  assert.equal((await repositories.notes.getActive()).length, 2);

  await repositories.taskNotes.link(taskOne.id, noteOne.id, 12);
  await repositories.taskNotes.link(taskOne.id, noteTwo.id, 13);
  await repositories.taskNotes.link(taskTwo.id, noteOne.id, 14);
  assert.equal((await repositories.taskNotes.getForTask(taskOne.id)).length, 2);
  assert.equal((await repositories.taskNotes.getForNote(noteOne.id)).length, 2);
  assert.deepEqual(await repositories.taskNotes.link(taskOne.id, noteOne.id, 99), {
    taskId: taskOne.id,
    noteId: noteOne.id,
    createdAt: 12,
  });

  const changesBeforeInvalidLink = (await repositories.syncChanges.getAll()).length;
  await assert.rejects(repositories.taskNotes.link('missing-task', noteOne.id), /does not exist/);
  assert.equal((await repositories.taskNotes.getForNote(noteOne.id)).length, 2);
  assert.equal((await repositories.syncChanges.getAll()).length, changesBeforeInvalidLink);

  assert.equal(await repositories.taskNotes.unlink(taskOne.id, noteOne.id), true);
  assert.equal(await repositories.notes.get(noteOne.id).then((note) => note?.title), 'First note');
  assert.equal((await repositories.taskNotes.getForNote(noteOne.id)).length, 1);

  assert.equal(await repositories.notes.delete(noteOne.id, 20), true);
  assert.equal((await repositories.notes.get(noteOne.id))?.deletedAt, 20);
  assert.equal((await repositories.notes.getActive()).length, 1);
  await assert.rejects(repositories.taskNotes.link(taskOne.id, noteOne.id), /active note/);

  await assert.rejects(repositories.lists.delete('inbox'), /primary list cannot be deleted/i);
  assert.ok(await repositories.lists.get('inbox'));

  assert.equal(await repositories.tasks.delete(taskOne.id), true);
  assert.equal(await repositories.tasks.delete(taskOne.id), false);
  assert.equal((await repositories.taskNotes.getForTask(taskOne.id)).length, 0);
  assert.equal((await repositories.notes.get(noteTwo.id))?.title, 'Second note');
  assert.ok((await repositories.syncChanges.getAll()).length >= 10);

  assert.equal(await repositories.tasks.delete(taskTwo.id), true);
  await assert.rejects(repositories.lists.delete('inbox'), /primary list cannot be deleted/i);
  await repositories.syncChanges.acknowledge((await repositories.syncChanges.getAll()).map((change) => change.id));
  assert.deepEqual(await repositories.syncChanges.getAll(), []);
  db.close();
});

test('aborts an incompatible legacy schema upgrade and retains its original store data', async () => {
  const name = testName('unsupported-schema');
  const oldDb = await openDB(name, 1, {
    upgrade(db) {
      db.createObjectStore('tasks', { keyPath: 'wrongKey' });
      db.createObjectStore('lists', { keyPath: 'id' });
      db.createObjectStore('kv');
    },
  });
  await oldDb.put('tasks', { wrongKey: 'sentinel', title: 'Do not lose' });
  oldDb.close();

  await assert.rejects(openDatabase(name), /Unsupported todo-db schema/);
  const stillV1 = trackDatabase(await openDB(name));
  assert.equal(stillV1.version, 1);
  assert.deepEqual(await stillV1.get('tasks', 'sentinel'), {
    wrongKey: 'sentinel',
    title: 'Do not lose',
  });
  assert.equal(stillV1.objectStoreNames.contains('notes'), false);
  stillV1.close();
});
