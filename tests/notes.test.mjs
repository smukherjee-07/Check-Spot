import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { deleteDB } from 'idb';
import { openDatabase } from '../src/db/database.ts';
import { createRepositories } from '../src/db/repositories.ts';
import { createNoteService } from '../src/features/notes/noteService.ts';

const names = new Set();
const connections = new Set();
async function fixture(label) {
  const name = `check-spot-notes-${label}-${crypto.randomUUID()}`;
  names.add(name);
  const db = await openDatabase(name);
  connections.add(db);
  const repos = createRepositories(db);
  return { db, repos, notes: createNoteService(async () => repos) };
}
async function addTask(repos, id, title = id) {
  await repos.tasks.put({ id, title, list: 'inbox', done: false, created: 1 });
}
after(async () => {
  for (const db of connections) db.close();
  for (const name of names) await deleteDB(name);
});

test('creates independent notes, updates content and title timestamps, searches, and persists after reopening', async () => {
  const { db, repos, notes } = await fixture('independent');
  const note = await notes.create('  Reading list  ', 'Long form note content', 100);
  assert.equal(note.title, 'Reading list');
  assert.equal((await repos.tasks.getAll()).length, 0);
  assert.deepEqual(await notes.list('long form'), [note]);
  assert.deepEqual(await notes.list('READING'), [note]);
  assert.deepEqual(await notes.list('not present'), []);

  const updated = await notes.update(note.id, { title: 'Books', content: 'Edited notes about local storage.' });
  assert.equal(updated.title, 'Books');
  assert.equal(updated.content, 'Edited notes about local storage.');
  assert.ok(updated.updatedAt > note.updatedAt);
  assert.equal((await notes.list('storage'))[0].id, note.id);
  db.close();

  const reopened = await openDatabase(db.name);
  connections.add(reopened);
  const reopenedNotes = createNoteService(async () => createRepositories(reopened));
  assert.equal((await reopenedNotes.list())[0].content, 'Edited notes about local storage.');
  reopened.close();
});

test('supports many-to-many links, rejects dangling links, and makes duplicate link calls idempotent', async () => {
  const { db, repos, notes } = await fixture('many-to-many');
  await addTask(repos, 'task-a', 'Task A');
  await addTask(repos, 'task-b', 'Task B');
  const noteOne = await notes.create('Note one', '', 10);
  const noteTwo = await notes.create('Note two', '', 11);

  await notes.link('task-a', noteOne.id);
  const beforeDuplicate = (await repos.syncChanges.getAll()).length;
  await notes.link('task-a', noteOne.id);
  assert.equal((await repos.syncChanges.getAll()).length, beforeDuplicate);
  await notes.link('task-b', noteOne.id);
  await notes.link('task-a', noteTwo.id);
  assert.deepEqual((await repos.taskNotes.getForNote(noteOne.id)).map((link) => link.taskId).sort(), ['task-a', 'task-b']);
  assert.deepEqual((await repos.taskNotes.getForTask('task-a')).map((link) => link.noteId).sort(), [noteOne.id, noteTwo.id].sort());
  assert.deepEqual((await notes.getLinkedTasks(noteOne.id)).map((task) => task.id).sort(), ['task-a', 'task-b']);
  assert.deepEqual((await notes.getLinkedNotes('task-a')).map((item) => item.id).sort(), [noteOne.id, noteTwo.id].sort());
  await assert.rejects(notes.link('missing-task', noteOne.id), /task .* does not exist/);
  await assert.rejects(notes.link('task-a', 'missing-note'), /active note .* does not exist/);
  assert.equal((await repos.taskNotes.getForNote(noteOne.id)).length, 2);
  db.close();
});

test('unlinking removes only the relationship and preserves both task and note records', async () => {
  const { db, repos, notes } = await fixture('unlink');
  await addTask(repos, 'task-a');
  const note = await notes.create('Independent after unlink', 'Keep this', 1);
  await notes.link('task-a', note.id);
  await notes.unlink('task-a', note.id);
  assert.equal(await repos.taskNotes.getForTask('task-a').then((links) => links.length), 0);
  assert.equal((await notes.list())[0].id, note.id);
  assert.equal((await repos.tasks.get('task-a')).title, 'task-a');
  db.close();
});

test('deleting a task preserves notes and other task links; deleting a note cleans links but preserves tasks', async () => {
  const { db, repos, notes } = await fixture('delete-integrity');
  await addTask(repos, 'task-a', 'Task A');
  await addTask(repos, 'task-b', 'Task B');
  const noteOne = await notes.create('Shared note', 'Keep task B link', 5);
  const noteTwo = await notes.create('Second note', 'Linked only to task A', 6);
  await notes.link('task-a', noteOne.id);
  await notes.link('task-b', noteOne.id);
  await notes.link('task-a', noteTwo.id);

  assert.equal(await repos.tasks.delete('task-a'), true);
  assert.ok(await repos.notes.get(noteOne.id));
  assert.ok(await repos.notes.get(noteTwo.id));
  assert.deepEqual((await repos.taskNotes.getForNote(noteOne.id)).map((link) => link.taskId), ['task-b']);
  assert.equal((await repos.taskNotes.getForNote(noteTwo.id)).length, 0);

  await notes.delete(noteOne.id);
  const deleted = await repos.notes.get(noteOne.id);
  assert.equal(deleted.deletedAt, deleted.updatedAt);
  assert.equal((await repos.taskNotes.getForNote(noteOne.id)).length, 0);
  assert.ok(await repos.tasks.get('task-b'));
  assert.equal((await notes.list()).some((note) => note.id === noteOne.id), false);
  db.close();
});
