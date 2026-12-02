import type { LegacyTaskRecord, NoteRecord } from '../../db/schema';
import type { AppRepositories } from '../../db/repositories';
import { getRepositories } from '../../db/runtime.ts';

export interface NoteChanges {
  title: string;
  content: string;
}

export function createNoteService(getRepos: () => Promise<AppRepositories>) {
  return {
    async list(query = ''): Promise<NoteRecord[]> {
      const repos = await getRepos();
      const normalized = query.trim().toLocaleLowerCase();
      const notes = await repos.notes.getActive();
      return notes
        .filter((note) => !normalized || `${note.title}\n${note.content}`.toLocaleLowerCase().includes(normalized))
        .sort((left, right) => right.updatedAt - left.updatedAt || left.title.localeCompare(right.title));
    },
    async create(title = 'Untitled note', content = ''): Promise<NoteRecord> {
      const repos = await getRepos();
      return repos.notes.create(title.trim() || 'Untitled note', content);
    },
    async update(id: string, changes: NoteChanges): Promise<NoteRecord> {
      const title = changes.title.trim();
      if (!title) throw new Error('A note title cannot be empty.');
      const repos = await getRepos();
      const note = await repos.notes.update(id, { title, content: changes.content });
      if (!note) throw new Error('This note no longer exists. Refresh the notes list and try again.');
      return note;
    },
    async delete(id: string): Promise<void> {
      const repos = await getRepos();
      if (!(await repos.notes.delete(id))) throw new Error('This note no longer exists.');
    },
    async link(taskId: string, noteId: string): Promise<void> {
      const repos = await getRepos();
      await repos.taskNotes.link(taskId, noteId);
    },
    async unlink(taskId: string, noteId: string): Promise<void> {
      const repos = await getRepos();
      await repos.taskNotes.unlink(taskId, noteId);
    },
    async getLinkedTaskIds(noteId: string): Promise<string[]> {
      const repos = await getRepos();
      return (await repos.taskNotes.getForNote(noteId)).map((link) => link.taskId);
    },
    async getLinkedTasks(noteId: string): Promise<LegacyTaskRecord[]> {
      const repos = await getRepos();
      const links = await repos.taskNotes.getForNote(noteId);
      const tasks = await Promise.all(links.map((link) => repos.tasks.get(link.taskId)));
      return tasks.filter((task): task is LegacyTaskRecord => task !== undefined);
    },
    async getTasks(): Promise<LegacyTaskRecord[]> {
      const repos = await getRepos();
      return repos.tasks.getAll();
    },
    async getLinkedNotes(taskId: string): Promise<NoteRecord[]> {
      const repos = await getRepos();
      const links = await repos.taskNotes.getForTask(taskId);
      const notes = await Promise.all(links.map((link) => repos.notes.get(link.noteId)));
      return notes.filter((note): note is NoteRecord => note !== undefined && note.deletedAt === null);
    },
  };
}

export const noteService = createNoteService(getRepositories);
