import { openDB, type IDBPDatabase, type IDBPTransaction, type StoreNames } from 'idb';
import type { CheckSpotDB } from './schema';

export const DATABASE_NAME = 'todo-db';
export const DATABASE_VERSION = 2;

type KeyPath = string | string[] | null;
type UpgradeTransaction = IDBPTransaction<CheckSpotDB, StoreNames<CheckSpotDB>[], 'versionchange'>;

export class UnsupportedLegacySchemaError extends Error {
  constructor(storeName: string, expected: KeyPath, actual: KeyPath) {
    super(`Unsupported todo-db schema: store "${storeName}" has keyPath ${JSON.stringify(actual)}; expected ${JSON.stringify(expected)}. The upgrade was aborted without changing records.`);
    this.name = 'UnsupportedLegacySchemaError';
  }
}

function assertKeyPath(
  store: { keyPath: string | string[] | null },
  storeName: string,
  expected: KeyPath,
): UnsupportedLegacySchemaError | undefined {
  const actual = store.keyPath as KeyPath;
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    return new UnsupportedLegacySchemaError(storeName, expected, actual);
  }
  return undefined;
}

function abortUpgrade(tx: UpgradeTransaction, error: Error): Error {
  // Observe idb's transaction completion rejection as well as the open request rejection.
  void tx.done.catch(() => undefined);
  tx.abort();
  return error;
}

function upgradeSchema(
  db: IDBPDatabase<CheckSpotDB>,
  tx: UpgradeTransaction,
  oldVersion: number,
): Error | undefined {
  // Create the original stores only for a brand-new database. Never repair a partial
  // existing database by creating stores around unknown data.
  if (oldVersion === 0) {
    if (!db.objectStoreNames.contains('tasks')) db.createObjectStore('tasks', { keyPath: 'id' });
    if (!db.objectStoreNames.contains('lists')) db.createObjectStore('lists', { keyPath: 'id' });
    if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
  } else if (!(['tasks', 'lists', 'kv'] as const).every((name) => db.objectStoreNames.contains(name))) {
    return abortUpgrade(tx, new Error('Unsupported todo-db schema: a required legacy store is missing. The upgrade was aborted without changing records.'));
  }

  const legacySchemaError =
    assertKeyPath(tx.objectStore('tasks'), 'tasks', 'id') ??
    assertKeyPath(tx.objectStore('lists'), 'lists', 'id') ??
    assertKeyPath(tx.objectStore('kv'), 'kv', null);
  if (legacySchemaError) {
    return abortUpgrade(tx, legacySchemaError);
  }

  if (oldVersion < 2) {
    if (!db.objectStoreNames.contains('notes')) {
      db.createObjectStore('notes', { keyPath: 'id' }).createIndex('byUpdatedAt', 'updatedAt');
    }
    if (!db.objectStoreNames.contains('taskNotes')) {
      const links = db.createObjectStore('taskNotes', { keyPath: ['taskId', 'noteId'] });
      links.createIndex('byTaskId', 'taskId');
      links.createIndex('byNoteId', 'noteId');
    }
    if (!db.objectStoreNames.contains('syncChanges')) {
      db.createObjectStore('syncChanges', { keyPath: 'id' }).createIndex('byChangedAt', 'changedAt');
    }
  }

  // Validate pre-existing stores instead of silently replacing incompatible data.
  if (db.objectStoreNames.contains('notes')) {
    const notes = tx.objectStore('notes');
    const error = assertKeyPath(notes, 'notes', 'id');
    if (error) {
      return abortUpgrade(tx, error);
    }
    if (!notes.indexNames.contains('byUpdatedAt')) notes.createIndex('byUpdatedAt', 'updatedAt');
  }
  if (db.objectStoreNames.contains('taskNotes')) {
    const links = tx.objectStore('taskNotes');
    const error = assertKeyPath(links, 'taskNotes', ['taskId', 'noteId']);
    if (error) {
      return abortUpgrade(tx, error);
    }
    if (!links.indexNames.contains('byTaskId')) links.createIndex('byTaskId', 'taskId');
    if (!links.indexNames.contains('byNoteId')) links.createIndex('byNoteId', 'noteId');
  }
  if (db.objectStoreNames.contains('syncChanges')) {
    const changes = tx.objectStore('syncChanges');
    const error = assertKeyPath(changes, 'syncChanges', 'id');
    if (error) {
      return abortUpgrade(tx, error);
    }
    if (!changes.indexNames.contains('byChangedAt')) changes.createIndex('byChangedAt', 'changedAt');
  }
}

let defaultDatabasePromise: Promise<IDBPDatabase<CheckSpotDB>> | undefined;

function startOpen(name: string): Promise<IDBPDatabase<CheckSpotDB>> {
  let connection: IDBPDatabase<CheckSpotDB> | undefined;
  let schemaError: Error | undefined;
  let openingPromise: Promise<IDBPDatabase<CheckSpotDB>>;
  const resetDefaultConnection = () => {
    if (name === DATABASE_NAME && defaultDatabasePromise === openingPromise) {
      defaultDatabasePromise = undefined;
    }
  };
  openingPromise = openDB<CheckSpotDB>(name, DATABASE_VERSION, {
    upgrade(db, oldVersion, _newVersion, tx) {
      schemaError = upgradeSchema(db, tx, oldVersion);
    },
    blocking() {
      // A connection opened by this module closes before a later tab's upgrade.
      connection?.close();
      resetDefaultConnection();
    },
    blocked(currentVersion, blockedVersion) {
      console.warn(`Database upgrade is waiting for another tab (current ${currentVersion}, blocking ${blockedVersion}).`);
    },
    terminated() {
      console.error('The local database connection terminated unexpectedly.');
      resetDefaultConnection();
    },
  }).then((db) => {
    connection = db;
    return db;
  }).catch((error: unknown) => {
    resetDefaultConnection();
    if (schemaError) throw schemaError;
    throw error;
  });
  return openingPromise;
}

export function openDatabase(name = DATABASE_NAME): Promise<IDBPDatabase<CheckSpotDB>> {
  if (name !== DATABASE_NAME) return startOpen(name);
  defaultDatabasePromise ??= startOpen(name);
  return defaultDatabasePromise;
}

export function initializeDatabase(): Promise<IDBPDatabase<CheckSpotDB>> {
  return openDatabase();
}
