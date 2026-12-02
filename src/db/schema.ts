import type { DBSchema } from 'idb';

/** Fields observed in the legacy todo-db task records. */
export interface LegacyTaskRecord {
  id: string;
  title: string;
  list: string;
  done: boolean;
  pri?: number;
  created: number;
  due?: number | null;
  remind?: number | null;
  rep?: unknown;
  doneAt?: number | null;
  [field: string]: unknown;
}

/** Fields observed on legacy list records. */
export interface LegacyListRecord {
  id: string;
  name: string;
  [field: string]: unknown;
}

export interface NoteRecord {
  id: string;
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface TaskNoteRecord {
  taskId: string;
  noteId: string;
  createdAt: number;
}

export type SyncEntity = 'task' | 'list' | 'note' | 'taskNote';
export type SyncOperation = 'put' | 'delete';

/** Local change journal for a future sync adapter. No network sync is performed. */
export interface SyncChangeRecord {
  id: string;
  entity: SyncEntity;
  entityId: string;
  operation: SyncOperation;
  changedAt: number;
}

export interface CheckSpotDB extends DBSchema {
  tasks: {
    key: string;
    value: LegacyTaskRecord;
  };
  lists: {
    key: string;
    value: LegacyListRecord;
  };
  kv: {
    key: IDBValidKey;
    value: unknown;
  };
  notes: {
    key: string;
    value: NoteRecord;
    indexes: {
      byUpdatedAt: number;
    };
  };
  taskNotes: {
    key: [string, string];
    value: TaskNoteRecord;
    indexes: {
      byTaskId: string;
      byNoteId: string;
    };
  };
  syncChanges: {
    key: string;
    value: SyncChangeRecord;
    indexes: {
      byChangedAt: number;
    };
  };
}
