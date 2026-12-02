import { useCallback, useEffect, useState } from 'react';
import type { NoteRecord } from '../../../db/schema';
import { noteService } from '../noteService';

export function useNotes() {
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (query = '') => {
    setLoading(true);
    setError(null);
    try {
      setNotes(await noteService.list(query));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Notes could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function create(query = '') {
    const note = await noteService.create();
    await refresh(query);
    return note;
  }

  async function update(id: string, title: string, content: string, query = '') {
    const note = await noteService.update(id, { title, content });
    await refresh(query);
    return note;
  }

  async function remove(id: string, query = '') {
    await noteService.delete(id);
    await refresh(query);
  }

  async function link(taskId: string, noteId: string) {
    await noteService.link(taskId, noteId);
  }

  async function unlink(taskId: string, noteId: string) {
    await noteService.unlink(taskId, noteId);
  }

  return { notes, loading, error, refresh, create, update, remove, link, unlink };
}
