import { useEffect, useMemo, useState } from 'react';
import Sheet from '../../../components/Sheet';
import type { LegacyTaskRecord, NoteRecord } from '../../../db/schema';
import { useNotes } from '../hooks/useNotes';
import { noteService } from '../noteService';

interface NotesWorkspaceProps {
  contextTaskId: string | null;
  onOpenTask: (task: LegacyTaskRecord) => void;
  onClearTaskContext: () => void;
  onDirtyChange: (dirty: boolean) => void;
}

function updatedLabel(timestamp: number): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(timestamp);
}

export default function NotesWorkspace({ contextTaskId, onOpenTask, onClearTaskContext, onDirtyChange }: NotesWorkspaceProps) {
  const notes = useNotes();
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [savedNote, setSavedNote] = useState<NoteRecord | null>(null);
  const [linkedTasks, setLinkedTasks] = useState<LegacyTaskRecord[]>([]);
  const [allTasks, setAllTasks] = useState<LegacyTaskRecord[]>([]);
  const [taskNotes, setTaskNotes] = useState<NoteRecord[]>([]);
  const [linkingOpen, setLinkingOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => { void notes.refresh(query); }, 120);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let active = true;
    noteService.getTasks().then((tasks) => { if (active) setAllTasks(tasks); })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Tasks could not be loaded.'));
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    if (!selectedId) {
      setLinkedTasks([]);
      return () => { active = false; };
    }
    noteService.getLinkedTasks(selectedId).then((tasks) => { if (active) setLinkedTasks(tasks); })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Linked tasks could not be loaded.'));
    return () => { active = false; };
  }, [selectedId]);

  useEffect(() => {
    let active = true;
    if (!contextTaskId) {
      setTaskNotes([]);
      return () => { active = false; };
    }
    noteService.getLinkedNotes(contextTaskId).then((linked) => { if (active) setTaskNotes(linked); })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Linked notes could not be loaded.'));
    return () => { active = false; };
  }, [contextTaskId, notes.notes]);

  const selectedTask = allTasks.find((task) => task.id === contextTaskId) ?? null;
  const isDirty = Boolean(savedNote && (savedNote.title !== draftTitle || savedNote.content !== draftContent));
  const filteredNotes = useMemo(() => notes.notes, [notes.notes]);
  const linkedIds = useMemo(() => new Set(linkedTasks.map((task) => task.id)), [linkedTasks]);

  useEffect(() => { onDirtyChange(isDirty); }, [isDirty, onDirtyChange]);

  async function createNote() {
    if (isDirty && !window.confirm('Discard unsaved changes and create a note?')) return;
    setError(null);
    try {
      const note = await notes.create(query);
      setSelectedId(note.id);
      setDraftTitle(note.title);
      setDraftContent(note.content);
      setSavedNote(note);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Note could not be created.');
    }
  }

  function selectNote(note: NoteRecord) {
    if (note.id === selectedId) return;
    if (isDirty && !window.confirm('Discard unsaved changes and open another note?')) return;
    setSelectedId(note.id);
    setDraftTitle(note.title);
    setDraftContent(note.content);
    setSavedNote(note);
    setError(null);
  }

  async function saveNote() {
    if (!savedNote || !isDirty || saving) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await notes.update(savedNote.id, draftTitle, draftContent, query);
      setSavedNote(updated);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Note could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  async function deleteNote() {
    if (!savedNote || !window.confirm(`Delete “${savedNote.title}”? Its linked tasks will remain.`)) return;
    try {
      await notes.remove(savedNote.id, query);
      setSelectedId(null);
      setSavedNote(null);
      setDraftTitle('');
      setDraftContent('');
      setLinkedTasks([]);
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Note could not be deleted.');
    }
  }

  async function linkTask(taskId: string) {
    if (!savedNote) return;
    try {
      await notes.link(taskId, savedNote.id);
      setLinkedTasks(await noteService.getLinkedTasks(savedNote.id));
      setLinkingOpen(false);
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Note could not be linked.');
    }
  }

  async function unlinkTask(taskId: string) {
    if (!savedNote) return;
    try {
      await notes.unlink(taskId, savedNote.id);
      setLinkedTasks(await noteService.getLinkedTasks(savedNote.id));
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Note could not be unlinked.');
    }
  }

  async function linkToContextTask() {
    if (savedNote && contextTaskId) await linkTask(contextTaskId);
  }

  return (
    <section className="notes-workspace" aria-label="Notes">
      <div className="notes-heading">
        <div><h2>Notes</h2><p>Independent notes, ready when you need them.</p></div>
        <button className="button primary" onClick={() => void createNote()}>New note</button>
      </div>

      {selectedTask && <section className="task-notes-context" aria-label={`Notes linked to ${selectedTask.title}`}>
        <div className="task-notes-context-heading"><div><strong>Notes linked to {selectedTask.title}</strong><span>{taskNotes.length ? `${taskNotes.length} linked ${taskNotes.length === 1 ? 'note' : 'notes'}` : 'No linked notes yet'}</span></div><button className="text-button" onClick={onClearTaskContext}>Show all notes</button></div>
        <div className="task-note-links">
          {taskNotes.map((note) => <button className="chip" key={note.id} onClick={() => selectNote(note)}>{note.title}</button>)}
          {savedNote && !linkedIds.has(selectedTask.id) && <button className="button" onClick={() => void linkToContextTask()}>Link this note to task</button>}
        </div>
      </section>}

      <label className="notes-search-label" htmlFor="notes-search">Search notes</label>
      <input id="notes-search" className="notes-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search titles and content" />

      <div className="notes-layout">
        <aside className="notes-sidebar" aria-label="All notes">
          <div className="notes-list-heading"><span>{query ? 'Search results' : 'Recently updated'}</span><span>{filteredNotes.length}</span></div>
          {notes.loading && <p className="empty" role="status">Loading notes…</p>}
          {!notes.loading && filteredNotes.length === 0 && <p className="notes-empty">{query ? 'No notes match your search.' : 'No notes yet. Create one to get started.'}</p>}
          <div className="notes-list">
            {filteredNotes.map((note) => <button className={`note-list-item${note.id === selectedId ? ' selected' : ''}`} key={note.id} onClick={() => selectNote(note)}>
              <strong>{note.title}</strong><span>{note.content.trim().slice(0, 100) || 'No content yet'}</span><time dateTime={new Date(note.updatedAt).toISOString()}>{updatedLabel(note.updatedAt)}</time>
            </button>)}
          </div>
        </aside>

        <article className="note-editor" aria-label={savedNote ? `Edit ${savedNote.title}` : 'Note editor'}>
          {!savedNote && <div className="note-editor-empty"><span aria-hidden="true">✎</span><p>Select a note or create a new one.</p></div>}
          {savedNote && <>
            <div className="note-editor-topline"><time dateTime={new Date(savedNote.updatedAt).toISOString()}>Updated {updatedLabel(savedNote.updatedAt)}</time><div className="note-editor-actions"><button className="text-button destructive" onClick={() => void deleteNote()}>Delete</button><button className="button primary" disabled={!isDirty || saving} onClick={() => void saveNote()}>{saving ? 'Saving…' : isDirty ? 'Save' : 'Saved'}</button></div></div>
            <label className="visually-hidden" htmlFor="note-title">Note title</label>
            <input id="note-title" className="note-title-input" value={draftTitle} onChange={(event) => setDraftTitle(event.target.value)} maxLength={200} placeholder="Note title" />
            <label className="visually-hidden" htmlFor="note-content">Note content</label>
            <textarea id="note-content" className="note-content-input" value={draftContent} onChange={(event) => setDraftContent(event.target.value)} placeholder="Write a note…" spellCheck />
            <section className="note-linked-tasks" aria-label="Linked tasks">
              <div className="note-linked-heading"><h3>Linked tasks</h3><button className="text-button" onClick={() => setLinkingOpen(true)}>Link a task</button></div>
              {!linkedTasks.length && <p className="hint">This note is independent and is not linked to a task.</p>}
              {linkedTasks.map((task) => <div className="note-task-row" key={task.id}><button className="note-task-open" onClick={() => onOpenTask(task)}><span>{task.title}</span><small>Open task</small></button><button className="text-button" aria-label={`Unlink ${task.title}`} onClick={() => void unlinkTask(task.id)}>Unlink</button></div>)}
            </section>
          </>}
          {(error || notes.error) && <p className="inline-error" role="alert">{error ?? notes.error}</p>}
        </article>
      </div>

      {linkingOpen && savedNote && <Sheet title="Link a task" labelledBy="link-task-title" onClose={() => setLinkingOpen(false)}>
        <h2 id="link-task-title">Link a task</h2><p className="hint">The note remains independent. Linking it will not change either record.</p>
        <div className="link-task-options">
          {allTasks.filter((task) => !linkedIds.has(task.id)).map((task) => <button className="button" key={task.id} onClick={() => void linkTask(task.id)}><span>{task.title}</span><small>{task.list}</small></button>)}
          {!allTasks.some((task) => !linkedIds.has(task.id)) && <p className="notes-empty">There are no unlinked tasks available.</p>}
        </div>
      </Sheet>}
    </section>
  );
}
