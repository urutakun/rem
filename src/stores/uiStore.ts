import { create } from 'zustand';
import type { Action, PageContext, REMState, TaskFilter } from '../types';
import { sendToBackground, watchStorage } from '../services/messages';
import type { ApplyResult } from '../services/storage';
import { preferredNote } from '../services/storage';

export type DialogState =
  | { type: 'create-list' }
  | { type: 'rename-list'; listId: string }
  | { type: 'delete-list'; listId: string }
  | { type: 'clear-completed' }
  | { type: 'export-text'; title: string; text: string }
  | { type: 'replace-import'; data: unknown }
  | null;

export type MenuState =
  | { type: 'task'; id: string }
  | { type: 'priority'; id: string }
  | { type: 'status'; id: string }
  | { type: 'list' }
  | null;

interface UIStore {
  data: REMState | null;
  loadError: string | null;
  ready: boolean;
  status: 'idle' | 'saving' | 'saved' | 'error';
  statusMessage: string | null;
  noteStatus: 'idle' | 'saving' | 'saved' | 'error';
  noteStatusMessage: string | null;
  search: string;
  taskFilter: TaskFilter;
  selectedNoteId: string | null;
  editingTaskId: string | null;
  menu: MenuState;
  dialog: DialogState;
  view: 'main' | 'settings';
  boot: () => Promise<void>;
  applyRemote: (state: REMState) => void;
  dispatch: (action: Action, options?: { quiet?: boolean }) => Promise<ApplyResult>;
  setSearch: (search: string) => void;
  setTaskFilter: (taskFilter: TaskFilter) => void;
  setView: (view: 'main' | 'settings') => void;
  setMenu: (menu: MenuState) => void;
  setDialog: (dialog: DialogState) => void;
  setEditingTaskId: (editingTaskId: string | null) => void;
  selectNote: (selectedNoteId: string | null) => void;
  setNoteStatus: (noteStatus: UIStore['noteStatus'], noteStatusMessage?: string | null) => void;
  setTab: (tab: 'tasks' | 'notes') => Promise<void>;
  setList: (listId: string) => Promise<void>;
}

let booting = false;
let watching = false;

export const useUIStore = create<UIStore>((set, get) => ({
  data: null,
  loadError: null,
  ready: false,
  status: 'idle',
  statusMessage: null,
  noteStatus: 'idle',
  noteStatusMessage: null,
  search: '',
  taskFilter: 'all',
  selectedNoteId: null,
  editingTaskId: null,
  menu: null,
  dialog: null,
  view: 'main',

  async boot() {
    if (get().ready || booting) return;
    booting = true;
    ensureWatch();
    try {
      const response = await sendToBackground({ type: 'getState' });
      if (!response.ok) {
        set({ ready: true, loadError: response.message, data: response.state ?? null });
        return;
      }
      set({
        ready: true,
        loadError: null,
        data: response.state,
        selectedNoteId: preferredNote(response.state.notes, response.state.preferences.activeListId)?.id ?? null,
      });
    } catch (error) {
      set({
        ready: true,
        loadError: error instanceof Error ? error.message : 'Could not load saved data.',
      });
    } finally {
      booting = false;
    }
  },

  applyRemote(state) {
    const current = get();
    const selected = current.selectedNoteId;
    const stillThere = Boolean(selected && state.notes.some((note) => note.id === selected));
    set({
      data: state,
      loadError: null,
      ready: true,
      selectedNoteId: stillThere ? selected : (preferredNote(state.notes, state.preferences.activeListId)?.id ?? null),
      editingTaskId: current.editingTaskId && state.tasks.some((task) => task.id === current.editingTaskId) ? current.editingTaskId : null,
    });
  },

  async dispatch(action, options) {
    const quiet = options?.quiet ?? false;
    if (!quiet) set({ status: 'saving', statusMessage: null });
    let response: ApplyResult;
    try {
      response = await sendToBackground({ type: 'dispatch', action });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not save.';
      set({ status: 'error', statusMessage: message });
      return { ok: false, error: 'storage', message, state: get().data ?? undefined };
    }
    if (response.ok) {
      set({
        data: response.state,
        loadError: null,
        status: quiet ? get().status : 'saved',
        statusMessage: quiet ? get().statusMessage : 'Saved',
      });
      return response;
    }
    set({
      ...(response.state ? { data: response.state } : {}),
      status: 'error',
      statusMessage: response.message,
    });
    return response;
  },

  setSearch: (search) => set({ search }),
  setTaskFilter: (taskFilter) => set({ taskFilter }),
  setView: (view) => set({ view, menu: null }),
  setMenu: (menu) => set({ menu }),
  setDialog: (dialog) => set({ dialog, menu: dialog ? null : get().menu }),
  setEditingTaskId: (editingTaskId) => set({ editingTaskId, menu: null }),
  selectNote: (selectedNoteId) => set({ selectedNoteId }),
  setNoteStatus: (noteStatus, noteStatusMessage = null) => set({ noteStatus, noteStatusMessage }),

  async setTab(activeTab) {
    const data = get().data;
    if (!data || data.preferences.activeTab === activeTab) return;
    const previous = data;
    set({ data: { ...data, preferences: { ...data.preferences, activeTab } }, menu: null });
    const result = await get().dispatch({ type: 'setPreferences', activeTab }, { quiet: true });
    if (!result.ok && !result.state) set({ data: previous });
  },

  async setList(activeListId) {
    const data = get().data;
    if (!data || data.preferences.activeListId === activeListId) return;
    const previous = data;
    set({
      data: { ...data, preferences: { ...data.preferences, activeListId } },
      menu: null,
      selectedNoteId: preferredNote(data.notes, activeListId)?.id ?? null,
    });
    const result = await get().dispatch({ type: 'setPreferences', activeListId }, { quiet: true });
    if (!result.ok && !result.state) set({ data: previous });
  },
}));

function ensureWatch(): void {
  if (watching || typeof chrome === 'undefined' || !chrome.storage?.onChanged) return;
  watching = true;
  watchStorage((state) => useUIStore.getState().applyRemote(state));
}

export type { PageContext };
