import { useCallback, useEffect, useState } from 'react';
import { listService, type ListState } from '../listService';

const EMPTY: ListState = { lists: [], currentListId: 'inbox', primaryListId: 'inbox' };

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'List changes could not be saved.';
}

export function useLists() {
  const [state, setState] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    listService.load().then((result) => {
      if (current) {
        setState(result);
        setError(null);
      }
    }).catch((reason: unknown) => {
      if (current) setError(message(reason));
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [revision]);

  const perform = useCallback(async <T,>(operation: () => Promise<T>): Promise<T> => {
    setError(null);
    try {
      const value = await operation();
      setRevision((old) => old + 1);
      return value;
    } catch (reason) {
      setError(message(reason));
      throw reason;
    }
  }, []);

  return {
    ...state,
    loading,
    error,
    clearError: () => setError(null),
    select: (id: string) => perform(() => listService.select(id)),
    create: (name: string) => perform(() => listService.create(name)),
    rename: (id: string, name: string) => perform(() => listService.rename(id, name)),
    deleteList: (id: string) => perform(() => listService.delete(id)),
  };
}
