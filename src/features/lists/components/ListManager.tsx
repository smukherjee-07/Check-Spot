import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { LegacyListRecord } from '../../../db/schema';
import Sheet from '../../../components/Sheet';

interface ListManagerProps {
  open: boolean;
  initialMode?: 'manage' | 'create';
  lists: LegacyListRecord[];
  currentListId: string;
  primaryListId: string;
  onClose: () => void;
  onCreate: (name: string) => Promise<unknown>;
  onRename: (id: string, name: string) => Promise<unknown>;
  onDelete: (id: string) => Promise<unknown>;
}

type Mode = 'manage' | 'create' | 'rename';

export default function ListManager({ open, initialMode = 'manage', lists, currentListId, primaryListId, onClose, onCreate, onRename, onDelete }: ListManagerProps) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [editing, setEditing] = useState<LegacyListRecord | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = useCallback(() => { setError(null); onClose(); }, [onClose]);

  useEffect(() => {
    if (open) setMode(initialMode);
  }, [open, initialMode]);

  if (!open) return null;

  function startRename(list: LegacyListRecord) {
    setEditing(list);
    setName(list.name);
    setError(null);
    setMode('rename');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === 'create') await onCreate(name);
      else if (editing) await onRename(editing.id, name);
      close();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'List could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(list: LegacyListRecord) {
    if (list.id === primaryListId) return;
    const tasksMove = `Tasks in “${list.name}” will move to “${lists.find((item) => item.id === primaryListId)?.name ?? 'the primary list'}”.`;
    if (!window.confirm(`Delete “${list.name}”? ${tasksMove}`)) return;
    setBusy(true);
    setError(null);
    try {
      await onDelete(list.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'List could not be deleted.');
    } finally {
      setBusy(false);
    }
  }

  const title = mode === 'manage' ? 'Manage lists' : mode === 'create' ? 'New list' : 'Rename list';
  return (
    <Sheet title={title} labelledBy="list-manager-title" onClose={close}>
      <h2 id="list-manager-title">{title}</h2>
      {mode === 'manage' && <>
        <div className="managed-lists">
          {lists.map((list) => <div className="managed-list" key={list.id}>
            <span>{list.name}{list.id === currentListId ? <small>Current</small> : null}{list.id === primaryListId ? <small>Primary</small> : null}</span>
            <button className="button" disabled={busy} onClick={() => startRename(list)}>Rename</button>
            {list.id !== primaryListId && <button className="button destructive" disabled={busy} onClick={() => void remove(list)}>Delete</button>}
          </div>)}
        </div>
        <div className="sheet-actions"><button className="button" onClick={close}>Done</button><button className="button primary" onClick={() => { setName(''); setMode('create'); }}>New list</button></div>
      </>}
      {(mode === 'create' || mode === 'rename') && <form onSubmit={submit}>
        <label htmlFor="list-name">List name</label>
        <input id="list-name" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} autoFocus />
        <div className="sheet-actions"><button type="button" className="button" onClick={() => setMode('manage')}>Cancel</button><button className="button primary" disabled={busy || !name.trim()}>{mode === 'create' ? 'Create' : 'Save'}</button></div>
      </form>}
      {error && <p className="inline-error" role="alert">{error}</p>}
    </Sheet>
  );
}
