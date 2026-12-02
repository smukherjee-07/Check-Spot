import type { IDBPDatabase, IDBPObjectStore, IDBPTransaction, StoreNames } from 'idb';
import type {
  CheckSpotDB,
  LegacyListRecord,
  LegacyTaskRecord,
  NoteRecord,
  SyncEntity,
  SyncOperation,
  TaskNoteRecord,
} from './schema';

function appendChange(
  store: IDBPObjectStore<CheckSpotDB, ArrayLike<StoreNames<CheckSpotDB>>, 'syncChanges', 'readwrite'>,
  entity: SyncEntity,
  entityId: string,
  operation: SyncOperation,
  changedAt = Date.now(),
): Promise<string> {
  const id = globalThis.crypto.randomUUID();
  return store.put({ id, entity, entityId, operation, changedAt });
}

async function abortWith<Stores extends ArrayLike<StoreNames<CheckSpotDB>>, T>(
  tx: IDBPTransaction<CheckSpotDB, Stores, 'readwrite'>,
  error: Error,
): Promise<T> {
  try {
    tx.abort();
  } catch {
    // The transaction may already be inactive; its completion promise is still observed below.
  }
  await tx.done.catch(() => undefined);
  throw error;
}

export function createRepositories(db: IDBPDatabase<CheckSpotDB>) {
  const tasks = {
    get(id: string) {
      return db.get('tasks', id);
    },
    getAll() {
      return db.getAll('tasks');
    },
    async getByList(listId: string) {
      return (await db.getAll('tasks')).filter((task) => task.list === listId);
    },
    async put(task: LegacyTaskRecord) {
      const tx = db.transaction(['tasks', 'syncChanges'], 'readwrite');
      await tx.objectStore('tasks').put(task);
      await appendChange(tx.objectStore('syncChanges'), 'task', task.id, 'put');
      await tx.done;
    },
    async update(id: string, updater: (current: LegacyTaskRecord) => LegacyTaskRecord): Promise<LegacyTaskRecord | undefined> {
      const tx = db.transaction(['tasks', 'syncChanges'], 'readwrite');
      const store = tx.objectStore('tasks');
      const current = await store.get(id);
      if (!current) {
        await tx.done;
        return undefined;
      }
      let updated: LegacyTaskRecord;
      try {
        updated = updater(current);
      } catch (error) {
        return abortWith(tx, error instanceof Error ? error : new Error('Task update failed.'));
      }
      if (updated.id !== id) return abortWith(tx, new Error('A task update cannot change its id.'));
      await store.put(updated);
      await appendChange(tx.objectStore('syncChanges'), 'task', id, 'put');
      await tx.done;
      return updated;
    },
    async clearCompleted(listId: string) {
      const tx = db.transaction(['tasks', 'taskNotes', 'syncChanges'], 'readwrite');
      const taskStore = tx.objectStore('tasks');
      const completed = (await taskStore.getAll()).filter((task) => task.list === listId && task.done);
      const links = tx.objectStore('taskNotes');
      for (const task of completed) {
        const keys = await links.index('byTaskId').getAllKeys(task.id);
        for (const key of keys) {
          const compoundKey = key as [string, string];
          const link = await links.get(compoundKey);
          await links.delete(compoundKey);
          if (link) {
            await appendChange(tx.objectStore('syncChanges'), 'taskNote', JSON.stringify([link.taskId, link.noteId]), 'delete');
          }
        }
        await taskStore.delete(task.id);
        await appendChange(tx.objectStore('syncChanges'), 'task', task.id, 'delete');
      }
      await tx.done;
      return completed.length;
    },
    async delete(id: string) {
      const tx = db.transaction(['tasks', 'taskNotes', 'syncChanges'], 'readwrite');
      const taskStore = tx.objectStore('tasks');
      const existing = await taskStore.get(id);
      if (!existing) {
        await tx.done;
        return false;
      }

      const links = tx.objectStore('taskNotes');
      const keys = await links.index('byTaskId').getAllKeys(id);
      await Promise.all(keys.map(async (key) => {
        const link = await links.get(key as [string, string]);
        await links.delete(key as [string, string]);
        if (link) {
          await appendChange(tx.objectStore('syncChanges'), 'taskNote', JSON.stringify([link.taskId, link.noteId]), 'delete');
        }
      }));
      await taskStore.delete(id);
      await appendChange(tx.objectStore('syncChanges'), 'task', id, 'delete');
      await tx.done;
      return true;
    },
  };

  const lists = {
    get(id: string) {
      return db.get('lists', id);
    },
    getAll() {
      return db.getAll('lists');
    },
    async put(list: LegacyListRecord) {
      const tx = db.transaction(['lists', 'syncChanges'], 'readwrite');
      await tx.objectStore('lists').put(list);
      await appendChange(tx.objectStore('syncChanges'), 'list', list.id, 'put');
      await tx.done;
    },
    async update(id: string, updater: (current: LegacyListRecord) => LegacyListRecord): Promise<LegacyListRecord | undefined> {
      const tx = db.transaction(['lists', 'syncChanges'], 'readwrite');
      const store = tx.objectStore('lists');
      const current = await store.get(id);
      if (!current) {
        await tx.done;
        return undefined;
      }
      let updated: LegacyListRecord;
      try {
        updated = updater(current);
      } catch (error) {
        return abortWith(tx, error instanceof Error ? error : new Error('List update failed.'));
      }
      if (updated.id !== id) return abortWith(tx, new Error('A list update cannot change its id.'));
      await store.put(updated);
      await appendChange(tx.objectStore('syncChanges'), 'list', id, 'put');
      await tx.done;
      return updated;
    },
    async delete(id: string, moveTasksTo = 'inbox'): Promise<boolean> {
      const tx = db.transaction(['lists', 'tasks', 'syncChanges'], 'readwrite');
      const store = tx.objectStore('lists');
      const [existing, taskRecords] = await Promise.all([
        store.get(id),
        tx.objectStore('tasks').getAll(),
      ]);
      if (!existing) {
        await tx.done;
        return false;
      }
      if (id === 'inbox' || id === moveTasksTo) {
        return abortWith(tx, new Error('The primary list cannot be deleted.'));
      }

      const tasksToMove = taskRecords.filter((task) => task.list === id);
      if (tasksToMove.length) {
        const destination = await store.get(moveTasksTo);
        if (!destination) return abortWith(tx, new Error(`Cannot move tasks because destination list "${moveTasksTo}" does not exist.`));
        const taskStore = tx.objectStore('tasks');
        for (const task of tasksToMove) {
          await taskStore.put({ ...task, list: moveTasksTo });
          await appendChange(tx.objectStore('syncChanges'), 'task', task.id, 'put');
        }
      }
      await store.delete(id);
      await appendChange(tx.objectStore('syncChanges'), 'list', id, 'delete');
      await tx.done;
      return true;
    },
  };

  const settings = {
    get<T = unknown>(key: IDBValidKey): Promise<T | undefined> {
      return db.get('kv', key) as Promise<T | undefined>;
    },
    put<T>(key: IDBValidKey, value: T) {
      return db.put('kv', value, key);
    },
    delete(key: IDBValidKey) {
      return db.delete('kv', key);
    },
    getCurrentList() {
      return db.get('kv', 'cur') as Promise<string | undefined>;
    },
    setCurrentList(id: string) {
      return db.put('kv', id, 'cur');
    },
    getCustomSound() {
      return db.get('kv', 'customSound') as Promise<Blob | undefined>;
    },
    setCustomSound(sound: Blob) {
      return this.put('customSound', sound);
    },
  };

  const notes = {
    get(id: string) {
      return db.get('notes', id);
    },
    async getActive() {
      return (await db.getAllFromIndex('notes', 'byUpdatedAt')).filter((note) => note.deletedAt === null);
    },
    async put(note: NoteRecord) {
      const tx = db.transaction(['notes', 'syncChanges'], 'readwrite');
      await tx.objectStore('notes').put(note);
      await appendChange(tx.objectStore('syncChanges'), 'note', note.id, 'put', note.updatedAt);
      await tx.done;
    },
    async create(title: string, content = '', now = Date.now()): Promise<NoteRecord> {
      const note: NoteRecord = {
        id: globalThis.crypto.randomUUID(),
        title,
        content,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      await notes.put(note);
      return note;
    },
    async update(id: string, changes: Pick<NoteRecord, 'title' | 'content'>, now = Date.now()): Promise<NoteRecord | undefined> {
      const tx = db.transaction(['notes', 'syncChanges'], 'readwrite');
      const store = tx.objectStore('notes');
      const current = await store.get(id);
      if (!current || current.deletedAt !== null) {
        await tx.done;
        return undefined;
      }
      const updated: NoteRecord = {
        ...current,
        title: changes.title,
        content: changes.content,
        updatedAt: Math.max(now, current.updatedAt + 1),
      };
      await store.put(updated);
      await appendChange(tx.objectStore('syncChanges'), 'note', id, 'put', updated.updatedAt);
      await tx.done;
      return updated;
    },
    async delete(id: string, now = Date.now()) {
      const tx = db.transaction(['notes', 'taskNotes', 'syncChanges'], 'readwrite');
      const store = tx.objectStore('notes');
      const note = await store.get(id);
      if (!note || note.deletedAt !== null) {
        await tx.done;
        return false;
      }
      const deletedAt = Math.max(now, note.updatedAt + 1);
      await store.put({ ...note, updatedAt: deletedAt, deletedAt });
      await appendChange(tx.objectStore('syncChanges'), 'note', id, 'delete', deletedAt);
      const links = tx.objectStore('taskNotes');
      const keys = await links.index('byNoteId').getAllKeys(id);
      for (const key of keys) {
        const compoundKey = key as [string, string];
        const link = await links.get(compoundKey);
        await links.delete(compoundKey);
        if (link) {
          await appendChange(tx.objectStore('syncChanges'), 'taskNote', JSON.stringify([link.taskId, link.noteId]), 'delete', deletedAt);
        }
      }
      await tx.done;
      return true;
    },
  };

  const taskNotes = {
    async getForTask(taskId: string) {
      return db.getAllFromIndex('taskNotes', 'byTaskId', taskId);
    },
    async getForNote(noteId: string) {
      return db.getAllFromIndex('taskNotes', 'byNoteId', noteId);
    },
    async link(taskId: string, noteId: string, createdAt = Date.now()): Promise<TaskNoteRecord> {
      const tx = db.transaction(['tasks', 'notes', 'taskNotes', 'syncChanges'], 'readwrite');
      const [task, note] = await Promise.all([
        tx.objectStore('tasks').get(taskId),
        tx.objectStore('notes').get(noteId),
      ]);
      if (!task) return abortWith(tx, new Error(`Cannot link note: task "${taskId}" does not exist.`));
      if (!note || note.deletedAt !== null) return abortWith(tx, new Error(`Cannot link note: active note "${noteId}" does not exist.`));

      const key: [string, string] = [taskId, noteId];
      const linkStore = tx.objectStore('taskNotes');
      const existing = await linkStore.get(key);
      if (existing) {
        await tx.done;
        return existing;
      }

      const link: TaskNoteRecord = { taskId, noteId, createdAt };
      await linkStore.put(link);
      await appendChange(tx.objectStore('syncChanges'), 'taskNote', JSON.stringify(key), 'put', createdAt);
      await tx.done;
      return link;
    },
    async unlink(taskId: string, noteId: string): Promise<boolean> {
      const tx = db.transaction(['taskNotes', 'syncChanges'], 'readwrite');
      const key: [string, string] = [taskId, noteId];
      const store = tx.objectStore('taskNotes');
      const link = await store.get(key);
      if (!link) {
        await tx.done;
        return false;
      }
      await store.delete(key);
      await appendChange(tx.objectStore('syncChanges'), 'taskNote', JSON.stringify(key), 'delete');
      await tx.done;
      return true;
    },
  };

  const syncChanges = {
    getAll() {
      return db.getAllFromIndex('syncChanges', 'byChangedAt');
    },
    async acknowledge(ids: string[]) {
      const tx = db.transaction('syncChanges', 'readwrite');
      await Promise.all(ids.map((id) => tx.store.delete(id)));
      await tx.done;
    },
  };

  return { tasks, lists, settings, notes, taskNotes, syncChanges };
}

export type AppRepositories = ReturnType<typeof createRepositories>;
