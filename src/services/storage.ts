import {
  MAX_NOTE_CHARS,
  SCHEMA_VERSION,
  STORAGE_KEY,
  type Action,
  type List,
  type Note,
  type NotePatch,
  type PageContext,
  type Priority,
  type TaskStatus,
  type REMState,
  type RemTab,
  type Task,
  type TaskFilter,
  type TaskPatch,
} from '../types';
import { safeHttpUrl } from './urls';

export const PRIORITIES = new Set<Priority>(['none', 'low', 'medium', 'high']);
export const TASK_STATUSES = new Set<TaskStatus>(['none', 'in_dev', 'for_qa', 'backlog', 'for_deployment']);
const MAX_TITLE = 2000;
const MAX_LIST_NAME = 120;
export const DEFAULT_LIST_NAME = 'To Do';
const MAX_NOTE_TITLE = 500;

export interface Clock {
  now(): string;
  uuid(): string;
}

export const systemClock: Clock = {
  now: () => new Date().toISOString(),
  uuid: () => crypto.randomUUID(),
};

export interface KeyValueStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

export type ApplyResult =
  | {
      ok: true;
      changed: boolean;
      state: REMState;
      createdId?: string;
    }
  | {
      ok: false;
      error: 'conflict';
      message: string;
      state: REMState;
      entry?: Task | Note;
    }
  | {
      ok: false;
      error: 'validation' | 'storage' | 'unauthorized' | 'invalid';
      message: string;
      state?: REMState;
    };

export function chromeLocalStore(): KeyValueStore {
  return {
    get(key) {
      return new Promise((resolve, reject) => {
        chrome.storage.local.get(key, (result) => {
          const message = chrome.runtime.lastError?.message;
          if (message) reject(new Error(message));
          else resolve(result[key]);
        });
      });
    },
    set(key, value) {
      return new Promise((resolve, reject) => {
        chrome.storage.local.set({ [key]: value }, () => {
          const message = chrome.runtime.lastError?.message;
          if (message) reject(new Error(message));
          else resolve();
        });
      });
    },
  };
}

export class StorageRepository {
  private chain: Promise<void> = Promise.resolve();

  constructor(
    private readonly store: KeyValueStore,
    private readonly clock: Clock = systemClock,
  ) {}

  getState(): Promise<ApplyResult> {
    return this.enqueue(() => this.readResult());
  }

  dispatch(action: Action): Promise<ApplyResult> {
    return this.enqueue(() => this.apply(action));
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.chain.then(work, work);
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async readResult(): Promise<ApplyResult> {
    try {
      return { ok: true, changed: false, state: await this.read() };
    } catch (error) {
      return storageFailure(error);
    }
  }

  private async apply(action: Action): Promise<ApplyResult> {
    let current: REMState;
    try {
      current = await this.read();
    } catch (error) {
      if (action.type === 'import' && action.mode === 'replace') {
        const parsed = parseState(action.data);
        if (!parsed.ok) {
          return {
            ok: false,
            error: 'validation',
            message: `${parsed.error} Existing data was not changed.`,
          };
        }
        try {
          await this.store.set(STORAGE_KEY, parsed.state);
        } catch (writeError) {
          return storageFailure(writeError);
        }
        return { ok: true, changed: true, state: parsed.state };
      }
      return storageFailure(error);
    }

    const result = applyAction(current, action, this.clock);
    if (!result.ok || !result.changed) return result;
    try {
      await this.store.set(STORAGE_KEY, result.state);
    } catch (error) {
      return { ...storageFailure(error), state: current };
    }
    return result;
  }

  private async read(): Promise<REMState> {
    const loaded = loadStored(await this.store.get(STORAGE_KEY), this.clock);
    if (!loaded.ok) throw new Error(loaded.error);
    if (loaded.persist) await this.store.set(STORAGE_KEY, loaded.state);
    return loaded.state;
  }
}

export function loadStored(raw: unknown, clock: Clock): { ok: true; state: REMState; persist: boolean } | { ok: false; error: string } {
  if (raw == null) return { ok: true, state: createInitialState(clock), persist: true };
  const record = asRecord(raw);
  if (!record) return { ok: false, error: 'Saved data is unreadable.' };
  if (typeof record.schemaVersion === 'number' && record.schemaVersion > SCHEMA_VERSION) {
    return { ok: false, error: 'Saved data is from a newer version of REM.' };
  }
  if (record.schemaVersion === SCHEMA_VERSION) {
    const parsed = parseState(record);
    if (!parsed.ok) return parsed;
    return { ok: true, state: parsed.state, persist: false };
  }
  const migrated = migrateState(record, clock);
  if (!migrated.ok) return migrated;
  return { ok: true, state: migrated.state, persist: true };
}

export function createInitialState(clock: Clock): REMState {
  const list = makeList(DEFAULT_LIST_NAME, clock);
  return {
    schemaVersion: SCHEMA_VERSION,
    lists: [list],
    tasks: [],
    notes: [],
    preferences: { activeListId: list.id, activeTab: 'tasks' },
  };
}

export function applyAction(state: REMState, action: Action, clock: Clock): ApplyResult {
  switch (action.type) {
    case 'createTask':
      return createTask(state, action, clock);
    case 'updateTask':
      return updateTask(state, action, clock);
    case 'deleteTask':
      return deleteTask(state, action);
    case 'reorderTasks':
      return reorderTasks(state, action, clock);
    case 'clearCompleted':
      return clearCompleted(state, action.listId);
    case 'createNote':
      return createNote(state, action, clock);
    case 'updateNote':
      return updateNote(state, action, clock);
    case 'deleteNote':
      return deleteNote(state, action);
    case 'createList':
      return createList(state, action.name, clock);
    case 'renameList':
      return renameList(state, action, clock);
    case 'deleteList':
      return deleteList(state, action.id);
    case 'setPreferences':
      return setPreferences(state, action);
    case 'import':
      return importState(state, action.mode, action.data);
    default:
      return { ok: false, error: 'invalid', message: 'Unknown action.', state };
  }
}

export function parseState(value: unknown): { ok: true; state: REMState } | { ok: false; error: string } {
  const root = asRecord(value);
  if (!root) return { ok: false, error: 'Backup is not an object.' };
  let payload = root;
  if ('kind' in root && root.kind != null) {
    if (root.kind !== 'rem.backup') return { ok: false, error: 'Unsupported backup type.' };
    const inner = asRecord(root.state);
    if (!inner) return { ok: false, error: 'Backup is missing state.' };
    payload = inner;
  }
  if (payload.schemaVersion !== SCHEMA_VERSION) {
    return { ok: false, error: 'Unsupported data version.' };
  }
  if (!Array.isArray(payload.lists) || !Array.isArray(payload.tasks) || !Array.isArray(payload.notes)) {
    return { ok: false, error: 'Backup is missing lists, tasks, or notes.' };
  }

  const lists: List[] = [];
  const listIds = new Set<string>();
  for (const entry of payload.lists) {
    const parsed = parseList(entry);
    if (!parsed.ok) return parsed;
    if (listIds.has(parsed.list.id)) return { ok: false, error: 'Backup contains a duplicate list id.' };
    listIds.add(parsed.list.id);
    lists.push(parsed.list);
  }
  if (lists.length === 0) return { ok: false, error: 'At least one list is required.' };

  const tasks: Task[] = [];
  const taskIds = new Set<string>();
  for (const entry of payload.tasks) {
    const parsed = parseTask(entry, listIds);
    if (!parsed.ok) return parsed;
    if (taskIds.has(parsed.task.id)) return { ok: false, error: 'Backup contains a duplicate task id.' };
    taskIds.add(parsed.task.id);
    tasks.push(parsed.task);
  }

  const notes: Note[] = [];
  const noteIds = new Set<string>();
  for (const entry of payload.notes) {
    const parsed = parseNote(entry, listIds);
    if (!parsed.ok) return parsed;
    if (noteIds.has(parsed.note.id)) return { ok: false, error: 'Backup contains a duplicate note id.' };
    noteIds.add(parsed.note.id);
    notes.push(parsed.note);
  }

  const preferences = asRecord(payload.preferences);
  if (!preferences) return { ok: false, error: 'Preferences are missing.' };
  if (typeof preferences.activeListId !== 'string' || !listIds.has(preferences.activeListId)) {
    return { ok: false, error: 'Active list is invalid.' };
  }
  if (preferences.activeTab !== 'tasks' && preferences.activeTab !== 'notes') {
    return { ok: false, error: 'Active tab is invalid.' };
  }

  return {
    ok: true,
    state: {
      schemaVersion: SCHEMA_VERSION,
      lists,
      tasks,
      notes,
      preferences: {
        activeListId: preferences.activeListId,
        activeTab: preferences.activeTab,
      },
    },
  };
}

export function parseAction(value: unknown): Action | null {
  const record = asRecord(value);
  if (!record || typeof record.type !== 'string') return null;
  switch (record.type) {
    case 'createTask': {
      if (typeof record.listId !== 'string' || typeof record.title !== 'string') return null;
      const page = readOptionalPage(record.page);
      if (page === 'invalid') return null;
      return page ? { type: 'createTask', listId: record.listId, title: record.title, page } : { type: 'createTask', listId: record.listId, title: record.title };
    }
    case 'updateTask': {
      if (typeof record.id !== 'string' || !isRevision(record.expectedRevision)) return null;
      const patch = readTaskPatch(record.patch);
      if (!patch) return null;
      return { type: 'updateTask', id: record.id, expectedRevision: record.expectedRevision, patch };
    }
    case 'deleteTask':
      if (typeof record.id !== 'string' || !isRevision(record.expectedRevision)) return null;
      return { type: 'deleteTask', id: record.id, expectedRevision: record.expectedRevision };
    case 'reorderTasks': {
      if (typeof record.listId !== 'string' || !Array.isArray(record.orderedIds)) return null;
      if (!record.orderedIds.every((id) => typeof id === 'string')) return null;
      const expectedRevisions = readRevisionMap(record.expectedRevisions);
      if (!expectedRevisions) return null;
      return {
        type: 'reorderTasks',
        listId: record.listId,
        orderedIds: [...record.orderedIds],
        expectedRevisions,
      };
    }
    case 'clearCompleted':
      return typeof record.listId === 'string' ? { type: 'clearCompleted', listId: record.listId } : null;
    case 'createNote': {
      if (typeof record.listId !== 'string') return null;
      if (record.title != null && typeof record.title !== 'string') return null;
      if (record.content != null && typeof record.content !== 'string') return null;
      const page = readOptionalPage(record.page);
      if (page === 'invalid') return null;
      return {
        type: 'createNote',
        listId: record.listId,
        ...(typeof record.title === 'string' ? { title: record.title } : {}),
        ...(typeof record.content === 'string' ? { content: record.content } : {}),
        ...(page ? { page } : {}),
      };
    }
    case 'updateNote': {
      if (typeof record.id !== 'string' || !isRevision(record.expectedRevision)) return null;
      const patch = readNotePatch(record.patch);
      if (!patch) return null;
      return { type: 'updateNote', id: record.id, expectedRevision: record.expectedRevision, patch };
    }
    case 'deleteNote':
      if (typeof record.id !== 'string' || !isRevision(record.expectedRevision)) return null;
      return { type: 'deleteNote', id: record.id, expectedRevision: record.expectedRevision };
    case 'createList':
      return typeof record.name === 'string' ? { type: 'createList', name: record.name } : null;
    case 'renameList':
      if (typeof record.id !== 'string' || typeof record.name !== 'string') return null;
      return { type: 'renameList', id: record.id, name: record.name };
    case 'deleteList':
      return typeof record.id === 'string' ? { type: 'deleteList', id: record.id } : null;
    case 'setPreferences': {
      if (record.activeListId != null && typeof record.activeListId !== 'string') return null;
      if (record.activeTab != null && record.activeTab !== 'tasks' && record.activeTab !== 'notes') return null;
      return {
        type: 'setPreferences',
        ...(typeof record.activeListId === 'string' ? { activeListId: record.activeListId } : {}),
        ...(record.activeTab === 'tasks' || record.activeTab === 'notes' ? { activeTab: record.activeTab } : {}),
      };
    }
    case 'import':
      if (record.mode !== 'merge' && record.mode !== 'replace') return null;
      if (!('data' in record)) return null;
      return { type: 'import', mode: record.mode, data: record.data };
    default:
      return null;
  }
}

export function inboxList(state: REMState): List {
  const first = state.lists[0];
  if (!first) throw new Error('REM state has no lists.');
  let best = first;
  for (const list of state.lists) {
    if (list.createdAt < best.createdAt) best = list;
  }
  return best;
}

export function listEntryCounts(state: REMState, listId: string): { tasks: number; notes: number } {
  return {
    tasks: state.tasks.filter((task) => task.listId === listId).length,
    notes: state.notes.filter((note) => note.listId === listId).length,
  };
}

export function compareTasks(a: Task, b: Task): number {
  return a.order - b.order || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

export function tasksForList(state: REMState, listId: string): Task[] {
  return state.tasks.filter((task) => task.listId === listId).sort(compareTasks);
}

export function visibleTasks(tasks: Task[], filter: TaskFilter, query: string): Task[] {
  const needle = query.trim().toLowerCase();
  return tasks.filter((task) => {
    if (filter === 'active' && task.completed) return false;
    if (filter === 'completed' && !task.completed) return false;
    if (needle && !task.title.toLowerCase().includes(needle)) return false;
    return true;
  });
}

export function notesForList(state: REMState, listId: string, query = ''): Note[] {
  const needle = query.trim().toLowerCase();
  return state.notes
    .filter((note) => note.listId === listId)
    .filter((note) => !needle || note.title.toLowerCase().includes(needle) || note.content.toLowerCase().includes(needle))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
}

export function preferredNote(notes: Note[], listId: string): Note | null {
  return notesForList({ schemaVersion: SCHEMA_VERSION, lists: [], tasks: [], notes, preferences: { activeListId: listId, activeTab: 'notes' } }, listId)[0] ?? null;
}

export function taskProgress(tasks: Task[]): { done: number; total: number } {
  return {
    done: tasks.filter((task) => task.completed).length,
    total: tasks.length,
  };
}

export function reorderIds(fullSortedIds: string[], visibleIds: string[], nextVisibleIds: string[]): string[] | null {
  if (!sameMembers(visibleIds, nextVisibleIds)) return null;
  const visible = new Set(visibleIds);
  const positions: number[] = [];
  fullSortedIds.forEach((id, index) => {
    if (visible.has(id)) positions.push(index);
  });
  if (positions.length !== nextVisibleIds.length) return null;
  const next = [...fullSortedIds];
  positions.forEach((position, index) => {
    next[position] = nextVisibleIds[index] ?? next[position];
  });
  return next;
}

export function moveVisible(visibleIds: string[], id: string, direction: -1 | 1): string[] | null {
  const index = visibleIds.indexOf(id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= visibleIds.length) return null;
  const next = [...visibleIds];
  const [item] = next.splice(index, 1);
  if (!item) return null;
  next.splice(target, 0, item);
  return next;
}

export function moveBefore(visibleIds: string[], draggedId: string, targetId: string): string[] | null {
  if (draggedId === targetId || !visibleIds.includes(draggedId) || !visibleIds.includes(targetId)) return null;
  const next = visibleIds.filter((id) => id !== draggedId);
  next.splice(next.indexOf(targetId), 0, draggedId);
  return next;
}

export function mergeStates(current: REMState, incoming: REMState): REMState {
  const lists = new Map<string, List>();
  for (const list of current.lists) lists.set(list.id, list);
  for (const list of incoming.lists) {
    const previous = lists.get(list.id);
    lists.set(list.id, !previous || list.updatedAt >= previous.updatedAt ? list : previous);
  }
  const listIds = new Set(lists.keys());
  const tasks = mergeEntries(current.tasks, incoming.tasks).filter((task) => listIds.has(task.listId));
  const notes = mergeEntries(current.notes, incoming.notes).filter((note) => listIds.has(note.listId));
  const activeListId = listIds.has(current.preferences.activeListId)
    ? current.preferences.activeListId
    : inboxList({ ...current, lists: [...lists.values()] }).id;
  return {
    schemaVersion: SCHEMA_VERSION,
    lists: [...lists.values()],
    tasks,
    notes,
    preferences: { activeListId, activeTab: current.preferences.activeTab },
  };
}

function createTask(state: REMState, action: Extract<Action, { type: 'createTask' }>, clock: Clock): ApplyResult {
  const title = cleanTaskTitle(action.title);
  if (!title) return validation(state, 'Task title is empty.');
  if (title.length > MAX_TITLE) return validation(state, 'Task title is too long.');
  if (!state.lists.some((list) => list.id === action.listId)) return validation(state, 'List not found.');
  const page = action.page ? normalizePage(action.page) : undefined;
  if (action.page && !page) return validation(state, 'This page link is not allowed.');
  const now = clock.now();
  const task: Task = {
    id: clock.uuid(),
    listId: action.listId,
    title,
    completed: false,
    completedAt: null,
    priority: 'none',
    status: 'none',
    order: nextTopOrder(state.tasks.filter((item) => item.listId === action.listId)),
    createdAt: now,
    updatedAt: now,
    revision: 1,
    ...(page ? { page } : {}),
  };
  return { ok: true, changed: true, state: { ...state, tasks: [...state.tasks, task] }, createdId: task.id };
}

function updateTask(state: REMState, action: Extract<Action, { type: 'updateTask' }>, clock: Clock): ApplyResult {
  const task = state.tasks.find((item) => item.id === action.id);
  if (!task) return validation(state, 'Task not found.');
  if (task.revision !== action.expectedRevision) {
    return conflict(state, 'This task was updated somewhere else. The change was not applied.', task);
  }
  const patch = action.patch;
  let title = task.title;
  if (patch.title !== undefined) {
    title = cleanTaskTitle(patch.title);
    if (!title) return validation(state, 'Task title is empty.');
    if (title.length > MAX_TITLE) return validation(state, 'Task title is too long.');
  }
  if (patch.priority !== undefined && !PRIORITIES.has(patch.priority)) {
    return validation(state, 'Priority is invalid.');
  }
  if (patch.status !== undefined && !TASK_STATUSES.has(patch.status)) {
    return validation(state, 'Status is invalid.');
  }
  let page = task.page;
  if (patch.page === null) page = undefined;
  if (patch.page) {
    const normalized = normalizePage(patch.page);
    if (!normalized) return validation(state, 'This page link is not allowed.');
    page = normalized;
  }
  const completed = patch.completed ?? task.completed;
  const completedAt = completed ? (task.completed ? task.completedAt : clock.now()) : null;
  const priority = patch.priority ?? task.priority;
  const status = patch.status ?? task.status;
  if (
    title === task.title &&
    completed === task.completed &&
    priority === task.priority &&
    status === task.status &&
    samePage(page, task.page) &&
    completedAt === task.completedAt
  ) {
    return { ok: true, changed: false, state };
  }
  const next: Task = {
    ...task,
    title,
    completed,
    completedAt,
    priority,
    status,
    updatedAt: clock.now(),
    revision: task.revision + 1,
  };
  if (page) next.page = page;
  else delete next.page;
  return { ok: true, changed: true, state: replaceTask(state, next) };
}

function deleteTask(state: REMState, action: Extract<Action, { type: 'deleteTask' }>): ApplyResult {
  const task = state.tasks.find((item) => item.id === action.id);
  if (!task) return validation(state, 'Task not found.');
  if (task.revision !== action.expectedRevision) {
    return conflict(state, 'This task was updated somewhere else. It was not deleted.', task);
  }
  return {
    ok: true,
    changed: true,
    state: { ...state, tasks: state.tasks.filter((item) => item.id !== task.id) },
  };
}

function reorderTasks(state: REMState, action: Extract<Action, { type: 'reorderTasks' }>, clock: Clock): ApplyResult {
  const listTasks = state.tasks.filter((task) => task.listId === action.listId);
  const ids = new Set(listTasks.map((task) => task.id));
  const ordered = new Set(action.orderedIds);
  if (ordered.size !== action.orderedIds.length || ordered.size !== ids.size || [...ids].some((id) => !ordered.has(id))) {
    return conflict(state, 'The list changed before it could be reordered.');
  }
  for (const task of listTasks) {
    if (action.expectedRevisions[task.id] !== task.revision) {
      return conflict(state, 'The list changed before it could be reordered.', task);
    }
  }
  const orderOf = new Map(action.orderedIds.map((id, index) => [id, index]));
  let changed = false;
  const now = clock.now();
  const tasks = state.tasks.map((task) => {
    if (task.listId !== action.listId) return task;
    const order = orderOf.get(task.id) ?? task.order;
    if (order === task.order) return task;
    changed = true;
    return { ...task, order, updatedAt: now, revision: task.revision + 1 };
  });
  return { ok: true, changed, state: changed ? { ...state, tasks } : state };
}

function clearCompleted(state: REMState, listId: string): ApplyResult {
  if (!state.lists.some((list) => list.id === listId)) return validation(state, 'List not found.');
  const deletedTasks = state.tasks.filter((task) => task.listId === listId && task.completed);
  if (deletedTasks.length === 0) return { ok: true, changed: false, state };
  const removed = new Set(deletedTasks.map((task) => task.id));
  return {
    ok: true,
    changed: true,
    state: { ...state, tasks: state.tasks.filter((task) => !removed.has(task.id)) },
  };
}

function createNote(state: REMState, action: Extract<Action, { type: 'createNote' }>, clock: Clock): ApplyResult {
  if (!state.lists.some((list) => list.id === action.listId)) return validation(state, 'List not found.');
  const title = cleanNoteTitle(action.title ?? '');
  const content = cleanNoteContent(action.content ?? '');
  if (title === null) return validation(state, 'Note title is too long.');
  if (content === null) return validation(state, 'Note is too long.');
  const page = action.page ? normalizePage(action.page) : undefined;
  if (action.page && !page) return validation(state, 'This page link is not allowed.');
  const now = clock.now();
  const note: Note = {
    id: clock.uuid(),
    listId: action.listId,
    title,
    content,
    createdAt: now,
    updatedAt: now,
    revision: 1,
    ...(page ? { page } : {}),
  };
  return { ok: true, changed: true, state: { ...state, notes: [...state.notes, note] }, createdId: note.id };
}

function updateNote(state: REMState, action: Extract<Action, { type: 'updateNote' }>, clock: Clock): ApplyResult {
  const note = state.notes.find((item) => item.id === action.id);
  if (!note) return validation(state, 'Note not found.');
  if (note.revision !== action.expectedRevision) {
    return conflict(state, 'This note was updated somewhere else. Your draft was kept.', note);
  }
  const title = action.patch.title === undefined ? note.title : cleanNoteTitle(action.patch.title);
  const content = action.patch.content === undefined ? note.content : cleanNoteContent(action.patch.content);
  if (title === null) return validation(state, 'Note title is too long.');
  if (content === null) return validation(state, 'Note is too long.');
  let page = note.page;
  if (action.patch.page === null) page = undefined;
  if (action.patch.page) {
    const normalized = normalizePage(action.patch.page);
    if (!normalized) return validation(state, 'This page link is not allowed.');
    page = normalized;
  }
  if (title === note.title && content === note.content && samePage(page, note.page)) {
    return { ok: true, changed: false, state };
  }
  const next: Note = { ...note, title, content, updatedAt: clock.now(), revision: note.revision + 1 };
  if (page) next.page = page;
  else delete next.page;
  return {
    ok: true,
    changed: true,
    state: { ...state, notes: state.notes.map((item) => (item.id === next.id ? next : item)) },
  };
}

function deleteNote(state: REMState, action: Extract<Action, { type: 'deleteNote' }>): ApplyResult {
  const note = state.notes.find((item) => item.id === action.id);
  if (!note) return validation(state, 'Note not found.');
  if (note.revision !== action.expectedRevision) {
    return conflict(state, 'This note was updated somewhere else. It was not deleted.', note);
  }
  return {
    ok: true,
    changed: true,
    state: { ...state, notes: state.notes.filter((item) => item.id !== note.id) },
  };
}

function createList(state: REMState, name: string, clock: Clock): ApplyResult {
  const clean = cleanListName(name);
  if (!clean) return validation(state, 'List name is empty.');
  if (clean.length > MAX_LIST_NAME) return validation(state, 'List name is too long.');
  const list = makeList(clean, clock);
  return {
    ok: true,
    changed: true,
    createdId: list.id,
    state: {
      ...state,
      lists: [...state.lists, list],
      preferences: { ...state.preferences, activeListId: list.id },
    },
  };
}

function renameList(state: REMState, action: Extract<Action, { type: 'renameList' }>, clock: Clock): ApplyResult {
  const list = state.lists.find((item) => item.id === action.id);
  if (!list) return validation(state, 'List not found.');
  const name = cleanListName(action.name);
  if (!name) return validation(state, 'List name is empty.');
  if (name.length > MAX_LIST_NAME) return validation(state, 'List name is too long.');
  if (name === list.name) return { ok: true, changed: false, state };
  const next = { ...list, name, updatedAt: clock.now() };
  return {
    ok: true,
    changed: true,
    state: { ...state, lists: state.lists.map((item) => (item.id === next.id ? next : item)) },
  };
}

function deleteList(state: REMState, id: string): ApplyResult {
  const list = state.lists.find((item) => item.id === id);
  if (!list) return validation(state, 'List not found.');
  if (list.id === inboxList(state).id) return validation(state, `${inboxList(state).name} cannot be deleted.`);
  const lists = state.lists.filter((item) => item.id !== id);
  const activeListId = state.preferences.activeListId === id ? inboxList({ ...state, lists }).id : state.preferences.activeListId;
  return {
    ok: true,
    changed: true,
    state: {
      ...state,
      lists,
      tasks: state.tasks.filter((task) => task.listId !== id),
      notes: state.notes.filter((note) => note.listId !== id),
      preferences: { ...state.preferences, activeListId },
    },
  };
}

function setPreferences(state: REMState, action: Extract<Action, { type: 'setPreferences' }>): ApplyResult {
  const activeListId = action.activeListId ?? state.preferences.activeListId;
  const activeTab = action.activeTab ?? state.preferences.activeTab;
  if (!state.lists.some((list) => list.id === activeListId)) return validation(state, 'List not found.');
  if (activeTab !== 'tasks' && activeTab !== 'notes') return validation(state, 'Active tab is invalid.');
  if (activeListId === state.preferences.activeListId && activeTab === state.preferences.activeTab) {
    return { ok: true, changed: false, state };
  }
  return { ok: true, changed: true, state: { ...state, preferences: { activeListId, activeTab } } };
}

function importState(state: REMState, mode: 'merge' | 'replace', data: unknown): ApplyResult {
  const parsed = parseState(data);
  if (!parsed.ok) {
    return validation(state, `${parsed.error} Existing data was not changed.`);
  }
  const next = mode === 'replace' ? parsed.state : mergeStates(state, parsed.state);
  const changed = JSON.stringify(next) !== JSON.stringify(state);
  return { ok: true, changed, state: changed ? next : state };
}

function migrateState(raw: Record<string, unknown>, clock: Clock): { ok: true; state: REMState } | { ok: false; error: string } {
  if (raw.lists != null && !Array.isArray(raw.lists)) return { ok: false, error: 'Saved lists are unreadable.' };
  if (raw.tasks != null && !Array.isArray(raw.tasks)) return { ok: false, error: 'Saved tasks are unreadable.' };
  if (raw.notes != null && !Array.isArray(raw.notes)) return { ok: false, error: 'Saved notes are unreadable.' };
  const now = clock.now();
  const lists: List[] = [];
  for (const entry of Array.isArray(raw.lists) ? raw.lists : []) {
    const record = asRecord(entry);
    if (!record) continue;
    const name = typeof record.name === 'string' && record.name.trim() ? cleanListName(record.name) : 'Untitled list';
    lists.push({
      id: typeof record.id === 'string' && record.id.trim() ? record.id.trim() : clock.uuid(),
      name: name && name.length <= MAX_LIST_NAME ? name : 'Untitled list',
      createdAt: typeof record.createdAt === 'string' && record.createdAt ? record.createdAt : now,
      updatedAt: typeof record.updatedAt === 'string' && record.updatedAt ? record.updatedAt : now,
    });
  }
  if (lists.length === 0) lists.push(makeList(DEFAULT_LIST_NAME, clock));
  const listIds = new Set(lists.map((list) => list.id));
  const fallbackListId = lists[0]?.id ?? inboxList({ schemaVersion: SCHEMA_VERSION, lists, tasks: [], notes: [], preferences: { activeListId: '', activeTab: 'tasks' } }).id;

  const tasks: Task[] = [];
  (Array.isArray(raw.tasks) ? raw.tasks : []).forEach((entry, index) => {
    const record = asRecord(entry);
    if (!record) return;
    const title = typeof record.title === 'string' ? cleanTaskTitle(record.title) : '';
    if (!title) return;
    const listId = typeof record.listId === 'string' && listIds.has(record.listId) ? record.listId : fallbackListId;
    const page = record.page ? normalizePage(record.page as PageContext) : undefined;
    tasks.push({
      id: typeof record.id === 'string' && record.id.trim() ? record.id.trim() : clock.uuid(),
      listId,
      title: title.slice(0, MAX_TITLE),
      completed: record.completed === true,
      completedAt: record.completed === true && typeof record.completedAt === 'string' ? record.completedAt : null,
      priority: PRIORITIES.has(record.priority as Priority) ? (record.priority as Priority) : 'none',
      status: TASK_STATUSES.has(record.status as TaskStatus) ? (record.status as TaskStatus) : 'none',
      order: typeof record.order === 'number' && Number.isFinite(record.order) ? record.order : index,
      createdAt: typeof record.createdAt === 'string' && record.createdAt ? record.createdAt : now,
      updatedAt: typeof record.updatedAt === 'string' && record.updatedAt ? record.updatedAt : now,
      revision: isRevision(record.revision) ? record.revision : 1,
      ...(page ? { page } : {}),
    });
  });

  const notes: Note[] = [];
  for (const entry of Array.isArray(raw.notes) ? raw.notes : []) {
    const record = asRecord(entry);
    if (!record) continue;
    const title = cleanNoteTitle(typeof record.title === 'string' ? record.title : '') ?? '';
    const content = cleanNoteContent(typeof record.content === 'string' ? record.content : '') ?? '';
    const listId = typeof record.listId === 'string' && listIds.has(record.listId) ? record.listId : fallbackListId;
    const page = record.page ? normalizePage(record.page as PageContext) : undefined;
    notes.push({
      id: typeof record.id === 'string' && record.id.trim() ? record.id.trim() : clock.uuid(),
      listId,
      title: title.slice(0, MAX_NOTE_TITLE),
      content: content.slice(0, MAX_NOTE_CHARS),
      createdAt: typeof record.createdAt === 'string' && record.createdAt ? record.createdAt : now,
      updatedAt: typeof record.updatedAt === 'string' && record.updatedAt ? record.updatedAt : now,
      revision: isRevision(record.revision) ? record.revision : 1,
      ...(page ? { page } : {}),
    });
  }

  const preferences = asRecord(raw.preferences);
  const requestedList = typeof preferences?.activeListId === 'string' ? preferences.activeListId : '';
  const activeTab: RemTab = preferences?.activeTab === 'notes' ? 'notes' : 'tasks';
  return {
    ok: true,
    state: {
      schemaVersion: SCHEMA_VERSION,
      lists,
      tasks,
      notes,
      preferences: {
        activeListId: listIds.has(requestedList) ? requestedList : lists[0]!.id,
        activeTab,
      },
    },
  };
}

function parseList(value: unknown): { ok: true; list: List } | { ok: false; error: string } {
  const record = asRecord(value);
  if (!record) return { ok: false, error: 'A list is not an object.' };
  const id = requireId(record.id);
  const name = typeof record.name === 'string' ? cleanListName(record.name) : '';
  if (!id) return { ok: false, error: 'A list is missing an id.' };
  if (!name) return { ok: false, error: 'A list is missing a name.' };
  if (name.length > MAX_LIST_NAME) return { ok: false, error: 'A list name is too long.' };
  if (!isTimestamp(record.createdAt) || !isTimestamp(record.updatedAt)) {
    return { ok: false, error: 'A list is missing timestamps.' };
  }
  return { ok: true, list: { id, name, createdAt: record.createdAt, updatedAt: record.updatedAt } };
}

function parseTask(value: unknown, listIds: Set<string> | null): { ok: true; task: Task } | { ok: false; error: string } {
  const record = asRecord(value);
  if (!record) return { ok: false, error: 'A task is not an object.' };
  const id = requireId(record.id);
  if (!id) return { ok: false, error: 'A task is missing an id.' };
  if (typeof record.listId !== 'string' || (listIds && !listIds.has(record.listId))) {
    return { ok: false, error: 'A task refers to a missing list.' };
  }
  const title = typeof record.title === 'string' ? cleanTaskTitle(record.title) : '';
  if (!title) return { ok: false, error: 'A task is missing a title.' };
  if (title.length > MAX_TITLE) return { ok: false, error: 'A task title is too long.' };
  if (typeof record.completed !== 'boolean') return { ok: false, error: 'A task has an invalid completed flag.' };
  if (!PRIORITIES.has(record.priority as Priority)) return { ok: false, error: 'A task has an invalid priority.' };
  let status: TaskStatus = 'none';
  if (record.status !== undefined) {
    if (!TASK_STATUSES.has(record.status as TaskStatus)) return { ok: false, error: 'A task has an invalid status.' };
    status = record.status as TaskStatus;
  }
  if (typeof record.order !== 'number' || !Number.isFinite(record.order)) return { ok: false, error: 'A task has an invalid order.' };
  if (!isRevision(record.revision)) return { ok: false, error: 'A task has an invalid revision.' };
  if (!isTimestamp(record.createdAt) || !isTimestamp(record.updatedAt)) return { ok: false, error: 'A task is missing timestamps.' };
  if (record.completedAt != null && typeof record.completedAt !== 'string') {
    return { ok: false, error: 'A task has an invalid completedAt.' };
  }
  const page = readStoredPage(record.page);
  if (page === 'invalid') return { ok: false, error: 'A task has an invalid page link.' };
  const task: Task = {
    id,
    listId: record.listId,
    title,
    completed: record.completed,
    completedAt: record.completed && typeof record.completedAt === 'string' ? record.completedAt : null,
    priority: record.priority as Priority,
    status,
    order: record.order,
    revision: record.revision,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...(page ? { page } : {}),
  };
  return { ok: true, task };
}

function parseNote(value: unknown, listIds: Set<string> | null): { ok: true; note: Note } | { ok: false; error: string } {
  const record = asRecord(value);
  if (!record) return { ok: false, error: 'A note is not an object.' };
  const id = requireId(record.id);
  if (!id) return { ok: false, error: 'A note is missing an id.' };
  if (typeof record.listId !== 'string' || (listIds && !listIds.has(record.listId))) {
    return { ok: false, error: 'A note refers to a missing list.' };
  }
  if (typeof record.title !== 'string' || typeof record.content !== 'string') {
    return { ok: false, error: 'A note is missing text.' };
  }
  const title = cleanNoteTitle(record.title);
  const content = cleanNoteContent(record.content);
  if (title === null) return { ok: false, error: 'A note title is too long.' };
  if (content === null) return { ok: false, error: 'A note is too long.' };
  if (!isRevision(record.revision) || !isTimestamp(record.createdAt) || !isTimestamp(record.updatedAt)) {
    return { ok: false, error: 'A note has invalid metadata.' };
  }
  const page = readStoredPage(record.page);
  if (page === 'invalid') return { ok: false, error: 'A note has an invalid page link.' };
  return {
    ok: true,
    note: {
      id,
      listId: record.listId,
      title,
      content,
      revision: record.revision,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      ...(page ? { page } : {}),
    },
  };
}

function readOptionalPage(value: unknown): PageContext | undefined | 'invalid' {
  if (value == null) return undefined;
  const page = readStoredPage(value);
  return page === 'invalid' || !page ? 'invalid' : page;
}

function readStoredPage(value: unknown): PageContext | undefined | 'invalid' {
  if (value == null) return undefined;
  const record = asRecord(value);
  if (!record || typeof record.title !== 'string' || typeof record.url !== 'string') return 'invalid';
  return normalizePage({ title: record.title, url: record.url }) ?? 'invalid';
}

function readTaskPatch(value: unknown): TaskPatch | null {
  const record = asRecord(value);
  if (!record) return null;
  const patch: TaskPatch = {};
  if ('title' in record) {
    if (typeof record.title !== 'string') return null;
    patch.title = record.title;
  }
  if ('completed' in record) {
    if (typeof record.completed !== 'boolean') return null;
    patch.completed = record.completed;
  }
  if ('priority' in record) {
    if (!PRIORITIES.has(record.priority as Priority)) return null;
    patch.priority = record.priority as Priority;
  }
  if ('status' in record) {
    if (!TASK_STATUSES.has(record.status as TaskStatus)) return null;
    patch.status = record.status as TaskStatus;
  }
  if ('page' in record) {
    if (record.page === null) patch.page = null;
    else {
      const page = readOptionalPage(record.page);
      if (page === 'invalid' || !page) return null;
      patch.page = page;
    }
  }
  return patch;
}

function readNotePatch(value: unknown): NotePatch | null {
  const record = asRecord(value);
  if (!record) return null;
  const patch: NotePatch = {};
  if ('title' in record) {
    if (typeof record.title !== 'string') return null;
    patch.title = record.title;
  }
  if ('content' in record) {
    if (typeof record.content !== 'string') return null;
    patch.content = record.content;
  }
  if ('page' in record) {
    if (record.page === null) patch.page = null;
    else {
      const page = readOptionalPage(record.page);
      if (page === 'invalid' || !page) return null;
      patch.page = page;
    }
  }
  return patch;
}

function readRevisionMap(value: unknown): Record<string, number> | null {
  const record = asRecord(value);
  if (!record) return null;
  const revisions: Record<string, number> = {};
  for (const [key, revision] of Object.entries(record)) {
    if (!isRevision(revision)) return null;
    revisions[key] = revision;
  }
  return revisions;
}

function normalizePage(page: PageContext): PageContext | null {
  if (typeof page?.title !== 'string' || typeof page.url !== 'string') return null;
  const url = safeHttpUrl(page.url);
  if (!url || url.length > 2048) return null;
  return { title: stripControls(page.title).slice(0, 500), url };
}

function makeList(name: string, clock: Clock): List {
  const now = clock.now();
  return { id: clock.uuid(), name, createdAt: now, updatedAt: now };
}

function replaceTask(state: REMState, task: Task): REMState {
  return { ...state, tasks: state.tasks.map((item) => (item.id === task.id ? task : item)) };
}

function nextTopOrder(tasks: Task[]): number {
  let min = 0;
  let found = false;
  for (const task of tasks) {
    if (!found || task.order < min) {
      min = task.order;
      found = true;
    }
  }
  return found ? min - 1 : 0;
}

function mergeEntries<T extends { id: string; revision: number; updatedAt: string }>(current: T[], incoming: T[]): T[] {
  const merged = new Map<string, T>();
  for (const item of current) merged.set(item.id, item);
  for (const item of incoming) {
    const previous = merged.get(item.id);
    if (!previous) {
      merged.set(item.id, item);
      continue;
    }
    const winner =
      previous.revision === item.revision
        ? item.updatedAt >= previous.updatedAt
          ? item
          : previous
        : item.revision > previous.revision
          ? item
          : previous;
    merged.set(item.id, winner);
  }
  return [...merged.values()];
}

function sameMembers(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  const a = [...left].sort();
  const b = [...right].sort();
  return a.every((id, index) => id === b[index]);
}

function samePage(left?: PageContext, right?: PageContext): boolean {
  if (!left && !right) return true;
  if (!left || !right) return false;
  return left.title === right.title && left.url === right.url;
}

function validation(state: REMState, message: string): ApplyResult {
  return { ok: false, error: 'validation', message, state };
}

function conflict(state: REMState, message: string, entry?: Task | Note): ApplyResult {
  return { ok: false, error: 'conflict', message, state, ...(entry ? { entry } : {}) };
}

function storageFailure(error: unknown): ApplyResult {
  const raw = error instanceof Error ? error.message : 'Could not access storage.';
  const message = /quota/i.test(raw)
    ? 'Storage is full. Export a backup or delete entries before adding more.'
    : raw;
  return { ok: false, error: 'storage', message };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function requireId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const id = value.trim();
  if (!id || id.length > 80) return null;
  return id;
}

function isRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

export function cleanTaskTitle(value: string): string {
  return stripControls(value).trim();
}

export function cleanListName(value: string): string {
  return stripControls(value).trim();
}

export function cleanNoteTitle(value: string): string | null {
  const title = stripControls(value);
  if (title.length > MAX_NOTE_TITLE) return null;
  return title;
}

export function cleanNoteContent(value: string): string | null {
  const content = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  if (content.length > MAX_NOTE_CHARS) return null;
  return content;
}

function stripControls(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, '');
}
