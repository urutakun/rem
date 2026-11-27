import { describe, expect, it } from 'vitest';
import { SCHEMA_VERSION, STORAGE_KEY, type REMState } from '../../src/types';
import {
  StorageRepository,
  applyAction,
  createInitialState,
  type Clock,
  inboxList,
  listEntryCounts,
  loadStored,
  mergeStates,
  moveBefore,
  moveVisible,
  parseState,
  reorderIds,
  taskProgress,
  tasksForList,
  visibleTasks,
  notesForList,
  type KeyValueStore,
} from '../../src/services/storage';

function clock(): Clock {
  let ticks = 0;
  let ids = 0;
  return {
    now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, ticks++)).toISOString(),
    uuid: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  };
}

function memory(initial?: unknown): KeyValueStore & { value: () => unknown; sets: number } {
  let current = initial;
  let sets = 0;
  return {
    async get(key) {
      return key === STORAGE_KEY ? structuredClone(current) : undefined;
    },
    async set(key, value) {
      if (key !== STORAGE_KEY) return;
      sets += 1;
      current = structuredClone(value);
    },
    value: () => current,
    get sets() {
      return sets;
    },
  };
}

function state(): REMState {
  return createInitialState(clock());
}

describe('storage', () => {
  it('starts with a To Do list and no entries', () => {
    const initial = state();
    expect(initial.schemaVersion).toBe(SCHEMA_VERSION);
    expect(initial.lists).toHaveLength(1);
    expect(initial.lists[0]?.name).toBe('To Do');
    expect(initial.tasks).toEqual([]);
    expect(initial.notes).toEqual([]);
    expect(taskProgress([])).toEqual({ done: 0, total: 0 });
  });

  it('rejects an empty task without changing state', () => {
    const initial = state();
    const before = structuredClone(initial);
    const result = applyAction(initial, { type: 'createTask', listId: initial.lists[0]!.id, title: '   ' }, clock());
    expect(result.ok).toBe(false);
    expect(initial).toEqual(before);
    if (!result.ok) expect(result.state).toEqual(before);
  });

  it('creates, completes, reorders, and reports progress', () => {
    const time = clock();
    let current = createInitialState(time);
    const listId = current.lists[0]!.id;
    const first = applyAction(current, { type: 'createTask', listId, title: '  Write spec  ' }, time);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    current = first.state;
    const second = applyAction(current, { type: 'createTask', listId, title: 'Ship build' }, time);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    current = second.state;
    const tasks = tasksForList(current, listId);
    expect(tasks.map((task) => task.title)).toEqual(['Ship build', 'Write spec']);
    expect(tasks[0]?.page).toBeUndefined();
    const completed = applyAction(current, { type: 'updateTask', id: tasks[1]!.id, expectedRevision: tasks[1]!.revision, patch: { completed: true } }, time);
    expect(completed.ok).toBe(true);
    if (!completed.ok) return;
    current = completed.state;
    expect(taskProgress(tasksForList(current, listId))).toEqual({ done: 1, total: 2 });
    const ordered = tasksForList(current, listId).map((task) => task.id).reverse();
    const revisions = Object.fromEntries(tasksForList(current, listId).map((task) => [task.id, task.revision]));
    const reordered = applyAction(current, { type: 'reorderTasks', listId, orderedIds: ordered, expectedRevisions: revisions }, time);
    expect(reordered.ok).toBe(true);
    if (!reordered.ok) return;
    expect(tasksForList(reordered.state, listId).map((task) => task.id)).toEqual(ordered);
  });

  it('does not overwrite a stale task edit', () => {
    const time = clock();
    let current = createInitialState(time);
    const listId = current.lists[0]!.id;
    const created = applyAction(current, { type: 'createTask', listId, title: 'Original' }, time);
    if (!created.ok) throw new Error('create failed');
    current = created.state;
    const task = current.tasks[0]!;
    const saved = applyAction(current, { type: 'updateTask', id: task.id, expectedRevision: 1, patch: { title: 'Newer' } }, time);
    if (!saved.ok) throw new Error('update failed');
    const stale = applyAction(saved.state, { type: 'updateTask', id: task.id, expectedRevision: 1, patch: { title: 'Stale' } }, time);
    expect(stale.ok).toBe(false);
    if (stale.ok || stale.error !== 'conflict') throw new Error('expected conflict');
    expect(stale.state.tasks[0]?.title).toBe('Newer');
  });

  it('keeps note edits that were acknowledged and surfaces conflicts', () => {
    const time = clock();
    let current = createInitialState(time);
    const listId = current.lists[0]!.id;
    const created = applyAction(current, { type: 'createNote', listId, title: 'Hello', content: 'Body' }, time);
    if (!created.ok) throw new Error('create failed');
    current = created.state;
    const note = current.notes[0]!;
    const saved = applyAction(current, { type: 'updateNote', id: note.id, expectedRevision: 1, patch: { content: 'Saved body' } }, time);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    const conflict = applyAction(saved.state, { type: 'updateNote', id: note.id, expectedRevision: 1, patch: { content: 'Other draft' } }, time);
    expect(conflict.ok).toBe(false);
    if (conflict.ok || conflict.error !== 'conflict') throw new Error('expected conflict');
    expect(conflict.state.notes[0]?.content).toBe('Saved body');
  });

  it('protects Inbox and deletes a custom list with its entries', () => {
    const time = clock();
    let current = createInitialState(time);
    const inbox = inboxList(current).id;
    const created = applyAction(current, { type: 'createList', name: 'Work' }, time);
    if (!created.ok) throw new Error('list failed');
    current = created.state;
    const work = current.lists.find((list) => list.name === 'Work')!;
    current = applyAction(current, { type: 'createTask', listId: work.id, title: 'One' }, time).state as REMState;
    current = applyAction(current, { type: 'createNote', listId: work.id, content: 'Note' }, time).state as REMState;
    expect(listEntryCounts(current, work.id)).toEqual({ tasks: 1, notes: 1 });
    const blocked = applyAction(current, { type: 'deleteList', id: inbox }, time);
    expect(blocked.ok).toBe(false);
    const removed = applyAction(current, { type: 'deleteList', id: work.id }, time);
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    expect(removed.state.lists.map((list) => list.id)).toEqual([inbox]);
    expect(removed.state.tasks).toEqual([]);
    expect(removed.state.notes).toEqual([]);
    expect(removed.state.preferences.activeListId).toBe(inbox);
  });

  it('searches only the current list', () => {
    const time = clock();
    let current = createInitialState(time);
    const inbox = current.lists[0]!.id;
    current = (applyAction(current, { type: 'createList', name: 'Other' }, time) as { state: REMState }).state;
    const other = current.preferences.activeListId;
    current = (applyAction(current, { type: 'createTask', listId: inbox, title: 'Alpha spec' }, time) as { state: REMState }).state;
    current = (applyAction(current, { type: 'createTask', listId: other, title: 'Alpha other' }, time) as { state: REMState }).state;
    current = (applyAction(current, { type: 'createNote', listId: inbox, title: 'Plans', content: 'alpha inside' }, time) as { state: REMState }).state;
    expect(visibleTasks(tasksForList(current, inbox), 'all', 'ALPHA').map((task) => task.title)).toEqual(['Alpha spec']);
    expect(notesForList(current, inbox, 'alpha').map((note) => note.title)).toEqual(['Plans']);
    expect(visibleTasks(tasksForList(current, inbox), 'active', 'missing')).toEqual([]);
  });

  it('rejects a bad import and can merge or replace a valid one', () => {
    const time = clock();
    const current = createInitialState(time);
    const invalid = applyAction(current, { type: 'import', mode: 'replace', data: { kind: 'nope' } }, time);
    expect(invalid.ok).toBe(false);
    if (invalid.ok) return;
    expect(invalid.state).toEqual(current);
    const incoming = createInitialState(time);
    const task = applyAction(incoming, { type: 'createTask', listId: incoming.lists[0]!.id, title: 'Imported' }, time);
    if (!task.ok) throw new Error('task failed');
    const replaced = applyAction(current, { type: 'import', mode: 'replace', data: { kind: 'rem.backup', exportedAt: time.now(), state: task.state } }, time);
    expect(replaced.ok).toBe(true);
    if (!replaced.ok) return;
    expect(replaced.state.tasks.map((item) => item.title)).toEqual(['Imported']);
    const local = applyAction(current, { type: 'createTask', listId: current.lists[0]!.id, title: 'Local' }, time);
    if (!local.ok) throw new Error('local failed');
    const merged = mergeStates(local.state, task.state);
    expect(merged.tasks.map((item) => item.title).sort()).toEqual(['Imported', 'Local']);
  });

  it('migrates older records without dropping them', () => {
    const time = clock();
    const loaded = loadStored(
      {
        lists: [{ id: 'inbox', name: 'To Do' }],
        tasks: [{ id: 'task-1', listId: 'inbox', title: 'Keep me', completed: false }],
        notes: [{ id: 'note-1', listId: 'missing', title: 'Note', content: 'Body' }],
      },
      time,
    );
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(loaded.persist).toBe(true);
    expect(loaded.state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(loaded.state.tasks[0]?.title).toBe('Keep me');
    expect(loaded.state.notes[0]?.listId).toBe('inbox');
  });

  it('refuses a newer schema instead of erasing it', () => {
    const loaded = loadStored({ schemaVersion: 99, lists: [], tasks: [], notes: [] }, clock());
    expect(loaded.ok).toBe(false);
  });

  it('serializes concurrent writes and keeps both tasks', async () => {
    let current: unknown;
    const store: KeyValueStore = {
      async get() {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 5);
        });
        return current ? structuredClone(current) : current;
      },
      async set(_key, value) {
        current = structuredClone(value);
      },
    };
    const repo = new StorageRepository(store, clock());
    const initial = await repo.getState();
    if (!initial.ok) throw new Error(initial.message);
    const listId = initial.state.lists[0]!.id;
    const [a, b] = await Promise.all([
      repo.dispatch({ type: 'createTask', listId, title: 'A' }),
      repo.dispatch({ type: 'createTask', listId, title: 'B' }),
    ]);
    expect(a.ok && b.ok).toBe(true);
    const saved = await repo.getState();
    if (!saved.ok) throw new Error(saved.message);
    expect(saved.state.tasks.map((task) => task.title).sort()).toEqual(['A', 'B']);
  });

  it('keeps existing data when storage rejects a write', async () => {
    const store = memory();
    const repo = new StorageRepository(store, clock());
    const initial = await repo.getState();
    if (!initial.ok) throw new Error(initial.message);
    store.set = async () => {
      throw new Error('QUOTA_BYTES quota exceeded');
    };
    const result = await repo.dispatch({ type: 'createTask', listId: initial.state.lists[0]!.id, title: 'Nope' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toMatch(/Storage is full/);
    expect(result.state?.tasks).toEqual([]);
  });

  it('handles a thousand tasks and a large note', () => {
    const time = clock();
    let current = createInitialState(time);
    const listId = current.lists[0]!.id;
    const started = performance.now();
    for (let index = 0; index < 1000; index += 1) {
      const result = applyAction(current, { type: 'createTask', listId, title: `Task ${index}` }, time);
      if (!result.ok) throw new Error(result.message);
      current = result.state;
    }
    expect(visibleTasks(tasksForList(current, listId), 'all', 'Task 999')).toHaveLength(1);
    expect(performance.now() - started).toBeLessThan(3000);
    const large = applyAction(current, { type: 'createNote', listId, title: 'Large', content: 'word '.repeat(50_000) }, time);
    expect(large.ok).toBe(true);
    if (!large.ok) return;
    expect(large.state.notes[0]?.content.length).toBeGreaterThan(100_000);
  });

  it('reorders a filtered list without losing hidden tasks', () => {
    const full = ['a', 'b', 'c'];
    const moved = moveVisible(['a', 'c'], 'a', 1);
    expect(reorderIds(full, ['a', 'c'], moved!)).toEqual(['c', 'b', 'a']);
    expect(moveBefore(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
  });

  it('rejects unsafe page links and accepts https', () => {
    const time = clock();
    const current = createInitialState(time);
    const listId = current.lists[0]!.id;
    const blocked = applyAction(current, { type: 'createTask', listId, title: 'Bad', page: { title: 'x', url: 'javascript:alert(1)' } }, time);
    expect(blocked.ok).toBe(false);
    const allowed = applyAction(current, { type: 'createTask', listId, title: 'Good', page: { title: 'Example', url: 'https://example.com/path' } }, time);
    expect(allowed.ok).toBe(true);
    if (!allowed.ok) return;
    expect(allowed.state.tasks[0]?.page).toEqual({ title: 'Example', url: 'https://example.com/path' });
    const parsed = parseState(allowed.state);
    expect(parsed.ok).toBe(true);
  });
});
