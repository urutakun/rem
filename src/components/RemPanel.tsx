import { Check, Settings as SettingsIcon, X } from 'lucide-react';
import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type MutableRefObject, type RefObject } from 'react';
import { copyText, listToMarkdown } from '../services/export';
import { listEntryCounts, moveVisible, reorderIds, tasksForList, visibleTasks } from '../services/storage';
import { formatShortcutHint, intentFromKey, isMacPlatform, useToggleShortcut } from '../hooks/useKeyboard';
import { useUIStore } from '../stores/uiStore';
import { ListSelector } from './ListSelector';
import { NoteEditor } from './NoteEditor';
import { Settings } from './Settings';
import { TaskList } from './TaskList';

export function RemPanel({
  mode,
  onRequestClose,
}: {
  mode: 'overlay' | 'page';
  onRequestClose?: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const flushRef = useRef<() => Promise<void>>(async () => undefined);
  const didFocus = useRef(false);
  const data = useUIStore((state) => state.data);
  const ready = useUIStore((state) => state.ready);
  const loadError = useUIStore((state) => state.loadError);
  const view = useUIStore((state) => state.view);
  const search = useUIStore((state) => state.search);
  const menu = useUIStore((state) => state.menu);
  const dialog = useUIStore((state) => state.dialog);
  const editingTaskId = useUIStore((state) => state.editingTaskId);
  const status = useUIStore((state) => state.status);
  const statusMessage = useUIStore((state) => state.statusMessage);
  const noteStatus = useUIStore((state) => state.noteStatus);
  const noteStatusMessage = useUIStore((state) => state.noteStatusMessage);
  const boot = useUIStore((state) => state.boot);
  const setView = useUIStore((state) => state.setView);
  const setSearch = useUIStore((state) => state.setSearch);
  const setMenu = useUIStore((state) => state.setMenu);
  const setDialog = useUIStore((state) => state.setDialog);
  const setEditingTaskId = useUIStore((state) => state.setEditingTaskId);
  const setTab = useUIStore((state) => state.setTab);
  const shortcut = useToggleShortcut();

  useEffect(() => {
    void boot();
  }, [boot]);

  useEffect(() => {
    if (!data || didFocus.current || view === 'settings') return;
    const frame = requestAnimationFrame(() => {
      const target =
        data.preferences.activeTab === 'notes'
          ? panelRef.current?.querySelector<HTMLElement>('[data-note-editor] textarea')
          : panelRef.current?.querySelector<HTMLElement>('[data-capture="task"]');
      target?.focus();
      if (target) didFocus.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [data, view]);

  const tab = data?.preferences.activeTab ?? 'tasks';
  const shownStatus = tab === 'notes' && view === 'main' ? noteStatus : status;
  const shownMessage = tab === 'notes' && view === 'main' ? noteStatusMessage : statusMessage;
  const hint = !shortcut.loaded
    ? 'Loading shortcut…'
    : shortcut.shortcut
      ? `${formatShortcutHint(shortcut.shortcut)} to toggle`
      : null;

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const intent = intentFromKey(
      {
        key: event.key,
        code: event.code,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        isComposing: event.nativeEvent.isComposing,
      },
      {
        open: true,
        innerOpen: Boolean(menu || dialog || editingTaskId),
        editingText: Boolean(target.closest('input, textarea')),
        taskListFocused: Boolean(target.closest('[data-task-list]')),
        noteFocused: Boolean(target.closest('[data-note-editor]')),
        mac: isMacPlatform(),
      },
    );
    if (!intent) return;
    if (intent.type === 'close-overlay' && !onRequestClose) return;
    event.preventDefault();
    event.stopPropagation();
    if (intent.type === 'close-inner') {
      if (menu) setMenu(null);
      else if (dialog) setDialog(null);
      else setEditingTaskId(null);
      return;
    }
    if (intent.type === 'close-overlay') onRequestClose?.();
    if (intent.type === 'tasks-tab') void setTab('tasks');
    if (intent.type === 'notes-tab') void setTab('notes');
    if (intent.type === 'focus-search') searchRef.current?.focus();
    if (intent.type === 'save-note') void flushRef.current();
    if (intent.type === 'move-task') focusTask(panelRef.current, intent.direction);
    if (intent.type === 'reorder-task') reorderFocused(panelRef.current, intent.direction);
  }

  return (
    <div className={mode === 'page' ? 'rem-shell rem-shell--page' : 'rem-shell'}>
      <div
        className="rem-panel rem-root"
        ref={panelRef}
        role={mode === 'overlay' ? 'dialog' : 'main'}
        aria-modal={mode === 'overlay' ? false : undefined}
        aria-label="REM"
        onKeyDown={onKeyDown}
        onMouseDown={(event) => {
          const target = event.target;
          if (target instanceof HTMLElement && !target.closest('[data-menu]')) setMenu(null);
        }}
      >
        <p className="sr-only" id="rem-shortcuts">
          Escape closes a menu, dialog, or REM. {isMacPlatform() ? 'Command' : 'Control'} Shift 1 opens tasks. {isMacPlatform() ? 'Command' : 'Control'} Shift 2 opens notes. {isMacPlatform() ? 'Command' : 'Control'} F focuses search.
        </p>
        <header className="rem-header">
          <div className="brand-row">
            <div className="brand">
              <Mark />
              <span className="brand-name">REM</span>
            </div>
            <div className="header-actions">
              <button type="button" className="icon-button" aria-label="Settings" aria-pressed={view === 'settings'} onClick={() => setView(view === 'settings' ? 'main' : 'settings')}>
                <SettingsIcon size={16} aria-hidden="true" />
              </button>
              {mode === 'overlay' && (
                <button type="button" className="icon-button" aria-label="Close REM" onClick={onRequestClose}>
                  <X size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          {hint && <p className="hint">{hint}</p>}
        </header>
        {loadError && (
          <p className="error-text" role="alert" style={{ padding: '8px 16px' }}>
            {loadError}
          </p>
        )}
        {!ready && <p className="empty">Loading…</p>}
        {view === 'settings' ? (
          <Settings />
        ) : (
          data && (
            <>
              <div className="rem-toolbar">
                <ListSelector />
              </div>
              <div className="tab-row rem-toolbar">
                <div className="tablist" role="tablist" aria-label="Sections">
                  <button type="button" className="tab" role="tab" aria-selected={tab === 'tasks'} onClick={() => void setTab('tasks')}>
                    Tasks
                  </button>
                  <button type="button" className="tab" role="tab" aria-selected={tab === 'notes'} onClick={() => void setTab('notes')}>
                    Notes
                  </button>
                </div>
                <input
                  ref={searchRef}
                  type="search"
                  className="search"
                  aria-label="Search"
                  placeholder="Search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
              {tab === 'tasks' ? <TaskList /> : <NoteEditor flushRef={flushRef} />}
              <footer className="rem-footer">
                <div className="footer-row">
                  <button type="button" onClick={() => void copyMarkdown(data.preferences.activeListId, setDialog)}>
                    Copy as Markdown
                  </button>
                  <SaveState status={shownStatus} message={shownMessage} />
                </div>
              </footer>
            </>
          )
        )}
        {dialog && data && <Dialogs flushRef={flushRef} />}
      </div>
    </div>
  );
}

function SaveState({ status, message }: { status: 'idle' | 'saving' | 'saved' | 'error'; message: string | null }) {
  if (status === 'idle') return null;
  return (
    <span className={status === 'error' ? 'error-text' : 'saved'} role={status === 'error' ? 'alert' : 'status'}>
      {status === 'saved' && (
        <>
          <Check size={14} aria-hidden="true" /> Saved
        </>
      )}
      {status === 'saving' && 'Saving…'}
      {status === 'error' && (message || 'Could not save')}
    </span>
  );
}

function Dialogs({ flushRef }: { flushRef: MutableRefObject<() => Promise<void>> }) {
  const dialog = useUIStore((state) => state.dialog);
  const data = useUIStore((state) => state.data);
  const setDialog = useUIStore((state) => state.setDialog);
  const dispatch = useUIStore((state) => state.dispatch);
  const dialogRef = useRef<HTMLElement | null>(null);
  const bindDialog = (node: HTMLElement | null) => {
    dialogRef.current = node;
  };
  useFocusTrap(dialog?.type ?? '', dialogRef);
  if (!dialog || !data) return null;

  if (dialog.type === 'export-text') {
    return (
      <div className="dialog-layer">
        <div className="dialog" role="dialog" aria-modal="true" aria-label={dialog.title} ref={bindDialog}>
          <h2>{dialog.title}</h2>
          <p>Clipboard access failed. Select the text below and copy it.</p>
          <textarea aria-label="Export text" readOnly value={dialog.text} autoFocus onFocus={(event) => event.currentTarget.select()} />
          <div className="dialog-actions">
            <button type="button" onClick={() => setDialog(null)}>
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (dialog.type === 'create-list' || dialog.type === 'rename-list') {
    const current = dialog.type === 'rename-list' ? data.lists.find((list) => list.id === dialog.listId)?.name ?? '' : '';
    return (
      <div className="dialog-layer">
        <form
          className="dialog"
          role="dialog"
          aria-modal="true"
          aria-label={dialog.type === 'create-list' ? 'New list' : 'Rename list'}
          ref={bindDialog}
          onSubmit={(event) => {
            event.preventDefault();
            const name = new FormData(event.currentTarget).get('name');
            if (typeof name !== 'string') return;
            const action = dialog.type === 'create-list' ? ({ type: 'createList', name } as const) : ({ type: 'renameList', id: dialog.listId, name } as const);
            void dispatch(action).then((result) => {
              if (result.ok) setDialog(null);
            });
          }}
        >
          <h2>{dialog.type === 'create-list' ? 'New list' : 'Rename list'}</h2>
          <input name="name" type="text" aria-label="List name" defaultValue={current} autoFocus required maxLength={120} />
          <div className="dialog-actions">
            <button type="button" onClick={() => setDialog(null)}>
              Cancel
            </button>
            <button type="submit" className="primary">
              Save
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (dialog.type === 'delete-list') {
    const list = data.lists.find((item) => item.id === dialog.listId);
    const counts = list ? listEntryCounts(data, list.id) : { tasks: 0, notes: 0 };
    return (
      <div className="dialog-layer">
        <div className="dialog" role="dialog" aria-modal="true" aria-label="Delete list" ref={bindDialog}>
          <h2>Delete list</h2>
          <p>
            Delete “{list?.name}”? This permanently deletes {counts.tasks} {counts.tasks === 1 ? 'task' : 'tasks'} and {counts.notes}{' '}
            {counts.notes === 1 ? 'note' : 'notes'}.
          </p>
          <div className="dialog-actions">
            <button type="button" autoFocus onClick={() => setDialog(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="danger"
              onClick={() => {
                if (!list) return;
                void dispatch({ type: 'deleteList', id: list.id }).then((result) => {
                  if (result.ok) setDialog(null);
                });
              }}
            >
              Delete
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (dialog.type === 'clear-completed') {
    const count = data.tasks.filter((task) => task.listId === data.preferences.activeListId && task.completed).length;
    return (
      <div className="dialog-layer">
        <div className="dialog" role="dialog" aria-modal="true" aria-label="Clear completed tasks" ref={bindDialog}>
          <h2>Clear completed</h2>
          <p>Delete {count} completed {count === 1 ? 'task' : 'tasks'}?</p>
          <div className="dialog-actions">
            <button type="button" autoFocus onClick={() => setDialog(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="danger"
              onClick={() => {
                void dispatch({ type: 'clearCompleted', listId: data.preferences.activeListId }).then((result) => {
                  if (result.ok) setDialog(null);
                });
              }}
            >
              Delete
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="dialog-layer">
      <div className="dialog" role="dialog" aria-modal="true" aria-label="Replace data" ref={bindDialog}>
        <h2>Replace data</h2>
        <p>Replace all lists, tasks, and notes on this device with the imported backup? This cannot be undone.</p>
        <div className="dialog-actions">
          <button type="button" autoFocus onClick={() => setDialog(null)}>
            Cancel
          </button>
          <button
            type="button"
            className="danger"
            onClick={() => {
              void flushRef.current().then(() =>
                dispatch({ type: 'import', mode: 'replace', data: dialog.data }).then((result) => {
                  if (result.ok) setDialog(null);
                }),
              );
            }}
          >
            Replace
          </button>
        </div>
      </div>
    </div>
  );
}

function useFocusTrap(token: string, ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!token || !ref.current) return;
    const root = ref.current;
    const focusable = () =>
      [...root.querySelectorAll<HTMLElement>('button, input, textarea, a[href], [tabindex]:not([tabindex="-1"])')].filter((element) => !element.hasAttribute('disabled'));
    focusable()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const items = focusable();
      const first = items[0];
      const last = items.at(-1);
      if (!first || !last) return;
      const scope = root.getRootNode();
      const current = scope instanceof ShadowRoot ? scope.activeElement : document.activeElement;
      if (event.shiftKey && current === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && current === last) {
        event.preventDefault();
        first.focus();
      }
    };
    root.addEventListener('keydown', onKey);
    return () => root.removeEventListener('keydown', onKey);
  }, [token, ref]);
}

async function copyMarkdown(listId: string, setDialog: (dialog: { type: 'export-text'; title: string; text: string } | null) => void) {
  const data = useUIStore.getState().data;
  if (!data) return;
  const text = listToMarkdown(data, listId);
  if (await copyText(text)) {
    useUIStore.setState({ status: 'saved', statusMessage: 'Saved' });
    return;
  }
  setDialog({ type: 'export-text', title: 'Markdown export', text });
}

function focusTask(root: HTMLElement | null, direction: -1 | 1) {
  if (!root) return;
  const current = activeElement(root);
  if (!current) return;
  const row = current.closest<HTMLElement>('[data-task-row]');
  if (!row) return;
  const rows = [...root.querySelectorAll<HTMLElement>('[data-task-row]')];
  const next = rows[rows.indexOf(row) + direction];
  const onCheckbox = current instanceof HTMLInputElement && current.type === 'checkbox';
  next?.querySelector<HTMLElement>(onCheckbox ? 'input[type="checkbox"]' : '[data-task-focus]')?.focus();
}

function reorderFocused(root: HTMLElement | null, direction: -1 | 1) {
  if (!root) return;
  const current = activeElement(root);
  const id = current?.closest<HTMLElement>('[data-task-row]')?.getAttribute('data-task-row');
  const state = useUIStore.getState();
  const data = state.data;
  if (!id || !data) return;
  const listId = data.preferences.activeListId;
  const all = tasksForList(data, listId);
  const visible = visibleTasks(all, state.taskFilter, state.search);
  const nextVisible = moveVisible(
    visible.map((task) => task.id),
    id,
    direction,
  );
  const orderedIds = nextVisible ? reorderIds(all.map((task) => task.id), visible.map((task) => task.id), nextVisible) : null;
  if (!orderedIds) return;
  void state.dispatch({
    type: 'reorderTasks',
    listId,
    orderedIds,
    expectedRevisions: Object.fromEntries(all.map((task) => [task.id, task.revision])),
  }).then((result) => {
    if (!result.ok) return;
    root.querySelector<HTMLElement>(`[data-task-focus="${CSS.escape(id)}"]`)?.focus();
  });
}

function activeElement(root: HTMLElement): HTMLElement | null {
  const scope = root.getRootNode();
  const current = scope instanceof ShadowRoot ? scope.activeElement : document.activeElement;
  return current instanceof HTMLElement ? current : null;
}

function Mark() {
  return (
    <svg className="mark" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M10 2.5 16.5 10 10 17.5 3.5 10 10 2.5Z" fill="currentColor" />
    </svg>
  );
}
