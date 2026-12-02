import type { LegacyListRecord } from '../../db/schema';
import type { AppRepositories } from '../../db/repositories';
import { getRepositories } from '../../db/runtime.ts';

export interface ListState {
  lists: LegacyListRecord[];
  currentListId: string;
  primaryListId: string;
}

const DEFAULT_LIST: LegacyListRecord = { id: 'inbox', name: 'Check Spot' };

export function createListService(getRepos: () => Promise<AppRepositories>) {
  return {
    async load(): Promise<ListState> {
      const repos = await getRepos();
      let lists = await repos.lists.getAll();
      if (!lists.length) {
        await repos.lists.put(DEFAULT_LIST);
        lists = [DEFAULT_LIST];
      }
      lists.sort((left, right) => left.id === 'inbox' ? -1 : right.id === 'inbox' ? 1 : left.name.localeCompare(right.name));
      const primaryListId = lists.find((list) => list.id === 'inbox')?.id ?? lists[0].id;
      const savedCurrent = await repos.settings.getCurrentList();
      const currentListId = lists.some((list) => list.id === savedCurrent) ? savedCurrent! : primaryListId;
      if (currentListId !== savedCurrent) await repos.settings.setCurrentList(currentListId);
      return { lists, currentListId, primaryListId };
    },
    async select(id: string): Promise<void> {
      const repos = await getRepos();
      if (!(await repos.lists.get(id))) throw new Error('This list no longer exists.');
      await repos.settings.setCurrentList(id);
    },
    async create(name: string): Promise<LegacyListRecord> {
      const cleanName = name.trim();
      if (!cleanName) throw new Error('Enter a list name.');
      const repos = await getRepos();
      const list = { id: globalThis.crypto.randomUUID(), name: cleanName };
      await repos.lists.put(list);
      await repos.settings.setCurrentList(list.id);
      return list;
    },
    async rename(id: string, name: string): Promise<LegacyListRecord> {
      const cleanName = name.trim();
      if (!cleanName) throw new Error('A list name cannot be empty.');
      const repos = await getRepos();
      const list = await repos.lists.update(id, (current) => ({ ...current, name: cleanName }));
      if (!list) throw new Error('This list no longer exists.');
      return list;
    },
    async delete(id: string): Promise<string> {
      const repos = await getRepos();
      const lists = await repos.lists.getAll();
      const primaryListId = lists.find((list) => list.id === 'inbox')?.id ?? lists[0]?.id;
      if (!primaryListId || id === primaryListId) throw new Error('The primary list cannot be deleted.');
      if (!(await repos.lists.delete(id, primaryListId))) throw new Error('This list no longer exists.');
      const current = await repos.settings.getCurrentList();
      const nextCurrent = current === id ? primaryListId : current ?? primaryListId;
      if (nextCurrent !== current) await repos.settings.setCurrentList(nextCurrent);
      return nextCurrent;
    },
  };
}

export const listService = createListService(getRepositories);
