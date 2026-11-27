import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { AUTOSAVE_DELAY_MS, type Note } from '../types';
import { useUIStore } from '../stores/uiStore';

interface Draft {
  id: string;
  title: string;
  content: string;
  baseRevision: number;
  dirty: boolean;
}

const emptyDraft = (): Draft => ({ id: '', title: '', content: '', baseRevision: 0, dirty: false });

export function NoteEditor({ flushRef }: { flushRef: MutableRefObject<() => Promise<void>> }) {
  const data = useUIStore((state) => state.data);
  const search = useUIStore((state) => state.search);
  const selectedNoteId = useUIStore((state) => state.selectedNoteId);
  const selectNote = useUIStore((state) => state.selectNote);
  const dispatch = useUIStore((state) => state.dispatch);
  const setNoteStatus = useUIStore((state) => state.setNoteStatus);
  const draftRef = useRef<Draft>(emptyDraft());
  const conflictRef = useRef<Draft | null>(null);
  const timer = useRef<number | null>(null);
  const tail = useRef(Promise.resolve());
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [conflict, setConflict] = useState<Draft | null>(null);

  const notes = data ? data.notes.filter((note) => note.listId === data.preferences.activeListId) : [];
  const needle = search.trim().toLowerCase();
  const visible = notes
    .filter((note) => !needle || note.title.toLowerCase().includes(needle) || note.content.toLowerCase().includes(needle))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  const selected = notes.find((note) => note.id === selectedNoteId) ?? null;

  function clearTimer() {
    if (timer.current != null) window.clearTimeout(timer.current);
    timer.current = null;
  }

  function showConflict(snap: Draft) {
    conflictRef.current = snap;
    setConflict(snap);
    setNoteStatus('error', 'Not saved — this note changed elsewhere.');
  }

  async function saveSnap(snap: Draft | null) {
    if (!snap?.dirty || conflictRef.current) return;
    const live = useUIStore.getState().data?.notes.find((note) => note.id === snap.id);
    if (!live) {
      setNoteStatus('error', 'This note was deleted somewhere else.');
      return;
    }
    if (snap.title === live.title && snap.content === live.content) {
      if (sameText(draftRef.current, snap)) {
        draftRef.current = { ...draftRef.current, dirty: false, baseRevision: live.revision };
        setNoteStatus('saved', null);
      }
      return;
    }
    setNoteStatus('saving', null);
    const result = await dispatch(
      { type: 'updateNote', id: snap.id, expectedRevision: snap.baseRevision, patch: { title: snap.title, content: snap.content } },
      { quiet: true },
    );
    if (result.ok) {
      const saved = result.state.notes.find((note) => note.id === snap.id);
      if (draftRef.current.id === snap.id) {
        draftRef.current.baseRevision = saved?.revision ?? snap.baseRevision;
        if (sameText(draftRef.current, snap)) {
          draftRef.current.dirty = false;
          setNoteStatus('saved', null);
        } else {
          void enqueue(() => (draftRef.current.dirty ? { ...draftRef.current } : null));
        }
      }
      return;
    }
    if (result.error === 'conflict') {
      showConflict(snap);
      return;
    }
    setNoteStatus('error', result.message);
  }

  function enqueue(read: () => Draft | null) {
    tail.current = tail.current.then(() => saveSnap(read())).catch(() => undefined);
    return tail.current;
  }

  function schedule() {
    if (conflictRef.current) return;
    clearTimer();
    setNoteStatus('saving', null);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      void enqueue(() => (draftRef.current.dirty ? { ...draftRef.current } : null));
    }, AUTOSAVE_DELAY_MS);
  }

  function flushNow() {
    clearTimer();
    return enqueue(() => (draftRef.current.dirty ? { ...draftRef.current } : null));
  }

  function adopt(note: Note) {
    draftRef.current = { id: note.id, title: note.title, content: note.content, baseRevision: note.revision, dirty: false };
    conflictRef.current = null;
    setConflict(null);
    setTitle(note.title);
    setContent(note.content);
    setNoteStatus('saved', null);
  }

  function edit(partial: Partial<Pick<Draft, 'title' | 'content'>>) {
    draftRef.current = { ...draftRef.current, ...partial, dirty: true };
    if (partial.title !== undefined) setTitle(partial.title);
    if (partial.content !== undefined) setContent(partial.content);
    schedule();
  }

  useEffect(() => {
    flushRef.current = flushNow;
  });

  useEffect(() => {
    if (!selected) return;
    if (!draftRef.current.id || draftRef.current.id !== selected.id) {
      if (draftRef.current.id && draftRef.current.id !== selected.id) {
        const previous = { ...draftRef.current };
        clearTimer();
        void enqueue(() => (previous.dirty ? previous : null));
      }
      adopt(selected);
      return;
    }
    if (draftRef.current.dirty && selected.revision !== draftRef.current.baseRevision) {
      if (selected.title !== draftRef.current.title || selected.content !== draftRef.current.content) showConflict({ ...draftRef.current });
      else {
        draftRef.current.baseRevision = selected.revision;
        draftRef.current.dirty = false;
        setNoteStatus('saved', null);
      }
      return;
    }
    if (!draftRef.current.dirty && (draftRef.current.title !== selected.title || draftRef.current.content !== selected.content || draftRef.current.baseRevision !== selected.revision)) {
      adopt(selected);
    }
  }, [selected?.id, selected?.revision, selected?.title, selected?.content]);

  useEffect(() => () => {
    clearTimer();
    const snap = { ...draftRef.current };
    void enqueue(() => (snap.dirty ? snap : null));
  }, []);

  async function createNote() {
    if (!data) return;
    await flushNow();
    const before = new Set(data.notes.map((note) => note.id));
    const result = await dispatch({ type: 'createNote', listId: data.preferences.activeListId, title: '', content: '' });
    if (!result.ok) return;
    const created = result.state.notes.find((note) => !before.has(note.id));
    if (created) selectNote(created.id);
  }

  async function overwrite() {
    const currentConflict = conflictRef.current;
    if (!currentConflict) return;
    const live = useUIStore.getState().data?.notes.find((note) => note.id === currentConflict.id);
    if (!live) return;
    const latest = draftRef.current.id === currentConflict.id ? draftRef.current : currentConflict;
    const result = await dispatch(
      { type: 'updateNote', id: currentConflict.id, expectedRevision: live.revision, patch: { title: latest.title, content: latest.content } },
      { quiet: true },
    );
    if (!result.ok) {
      setNoteStatus('error', result.message);
      return;
    }
    const saved = result.state.notes.find((note) => note.id === currentConflict.id);
    if (draftRef.current.id === currentConflict.id) {
      draftRef.current = {
        id: currentConflict.id,
        title: latest.title,
        content: latest.content,
        baseRevision: saved?.revision ?? live.revision,
        dirty: false,
      };
      setTitle(latest.title);
      setContent(latest.content);
    }
    conflictRef.current = null;
    setConflict(null);
    setNoteStatus('saved', null);
  }

  if (!data) return null;

  return (
    <div className="notes" data-note-editor>
      <div className="note-toolbar">
        <button type="button" onClick={() => void createNote()}>
          New note
        </button>
        {selected && (
          <button
            type="button"
            className="danger ghost"
            onClick={() => {
              void dispatch({ type: 'deleteNote', id: selected.id, expectedRevision: selected.revision });
            }}
          >
            Delete note
          </button>
        )}
      </div>
      {visible.length === 0 ? (
        <p className="empty">{needle ? 'No matching notes.' : 'No notes yet. Create one to start writing.'}</p>
      ) : (
        <div className="note-list" role="listbox" aria-label="Notes">
          {visible.map((note) => (
            <button
              key={note.id}
              type="button"
              className="note-option"
              role="option"
              aria-selected={note.id === selected?.id}
              onClick={() => {
                void flushNow().then(() => selectNote(note.id));
              }}
            >
              {note.title || 'Untitled'}
            </button>
          ))}
        </div>
      )}
      {selected && (
        <>
          {conflict && (
            <div className="conflict" role="alert">
              <p>This note changed in another tab. Your draft is still here.</p>
              <div className="note-actions">
                <button
                  type="button"
                  onClick={() => {
                    const live = useUIStore.getState().data?.notes.find((note) => note.id === selected.id);
                    if (live) adopt(live);
                  }}
                >
                  Reload saved note
                </button>
                <button type="button" className="primary" onClick={() => void overwrite()}>
                  Overwrite with mine
                </button>
              </div>
            </div>
          )}
          <input
            type="text"
            aria-label="Note title"
            placeholder="Title"
            value={title}
            maxLength={500}
            onChange={(event) => edit({ title: event.target.value })}
          />
          <textarea
            className="note-content"
            aria-label="Note body"
            placeholder="Write in Markdown..."
            value={content}
            maxLength={1_000_000}
            onChange={(event) => edit({ content: event.target.value })}
            onKeyDown={(event) => {
              const mac = /Mac|iPhone|iPad/.test(navigator.platform || '');
              const modified = mac ? event.metaKey : event.ctrlKey;
              if (modified && event.key === 'Enter' && !event.altKey && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.stopPropagation();
                void flushNow();
              }
            }}
          />
        </>
      )}
    </div>
  );
}

function sameText(current: Draft, snap: Draft): boolean {
  return current.id === snap.id && current.title === snap.title && current.content === snap.content;
}
