export const SCHEMA_VERSION = 1;
export const STORAGE_KEY = 'rem.state';
export const AUTOSAVE_DELAY_MS = 300;
export const MAX_NOTE_CHARS = 1_000_000;

export type Priority = 'none' | 'low' | 'medium' | 'high';
export type TaskStatus = 'none' | 'in_dev' | 'for_qa' | 'backlog' | 'for_deployment';
export type RemTab = 'tasks' | 'notes';
export type TaskFilter = 'all' | 'active' | 'completed';

export interface PageContext {
  title: string;
  url: string;
}

export interface List {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface EntryBase {
  id: string;
  listId: string;
  createdAt: string;
  updatedAt: string;
  page?: PageContext;
  revision: number;
}

export interface Task extends EntryBase {
  title: string;
  completed: boolean;
  completedAt: string | null;
  priority: Priority;
  status: TaskStatus;
  order: number;
}

export interface Note extends EntryBase {
  title: string;
  content: string;
}

export interface Preferences {
  activeListId: string;
  activeTab: RemTab;
}

export interface REMState {
  schemaVersion: number;
  lists: List[];
  tasks: Task[];
  notes: Note[];
  preferences: Preferences;
}

export interface TaskPatch {
  title?: string;
  completed?: boolean;
  priority?: Priority;
  status?: TaskStatus;
  page?: PageContext | null;
}

export interface NotePatch {
  title?: string;
  content?: string;
  page?: PageContext | null;
}

export type Action =
  | { type: 'createTask'; listId: string; title: string; page?: PageContext }
  | { type: 'updateTask'; id: string; expectedRevision: number; patch: TaskPatch }
  | { type: 'deleteTask'; id: string; expectedRevision: number }
  | {
      type: 'reorderTasks';
      listId: string;
      orderedIds: string[];
      expectedRevisions: Record<string, number>;
    }
  | { type: 'clearCompleted'; listId: string }
  | { type: 'createNote'; listId: string; title?: string; content?: string; page?: PageContext }
  | { type: 'updateNote'; id: string; expectedRevision: number; patch: NotePatch }
  | { type: 'deleteNote'; id: string; expectedRevision: number }
  | { type: 'createList'; name: string }
  | { type: 'renameList'; id: string; name: string }
  | { type: 'deleteList'; id: string }
  | { type: 'setPreferences'; activeListId?: string; activeTab?: RemTab }
  | { type: 'import'; mode: 'merge' | 'replace'; data: unknown };
