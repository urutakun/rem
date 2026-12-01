import { CornerDownLeft } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { moveBefore, reorderIds, taskProgress, tasksForList, visibleTasks } from '../services/storage';
import { useUIStore } from '../stores/uiStore';
import { TaskItem } from './TaskItem';

export function TaskList() {
  const data = useUIStore((state) => state.data);
  const search = useUIStore((state) => state.search);
  const taskFilter = useUIStore((state) => state.taskFilter);
  const editingTaskId = useUIStore((state) => state.editingTaskId);
  const menu = useUIStore((state) => state.menu);
  const dispatch = useUIStore((state) => state.dispatch);
  const setEditingTaskId = useUIStore((state) => state.setEditingTaskId);
  const setMenu = useUIStore((state) => state.setMenu);
  const setDialog = useUIStore((state) => state.setDialog);
  const [title, setTitle] = useState('');
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const composing = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    inputRef.current?.focus();
  });
  if (!data) return null;

  const listId = data.preferences.activeListId;
  const all = tasksForList(data, listId);
  const visible = visibleTasks(all, taskFilter, search);
  const progress = taskProgress(all);
  const ratio = progress.total === 0 ? 0 : (progress.done / progress.total) * 100;

  async function addTask() {
    const next = title.trim();
    if (!next) return;
    const result = await dispatch({ type: 'createTask', listId, title: next });
    if (result.ok) {
      refocus.current = true;
      setTitle('');
      inputRef.current?.focus();
    }
  }

  async function reorder(nextVisible: string[] | null) {
    if (!nextVisible) return;
    const orderedIds = reorderIds(all.map((task) => task.id), visible.map((task) => task.id), nextVisible);
    if (!orderedIds) return;
    const expectedRevisions = Object.fromEntries(all.map((task) => [task.id, task.revision]));
    await dispatch({ type: 'reorderTasks', listId, orderedIds, expectedRevisions });
  }

  return (
    <>
      <div className="progress-block">
        <p className="progress-label">
          {progress.done} of {progress.total} completed
        </p>
        <div
          className="progress"
          role="progressbar"
          aria-label="Completed tasks"
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.done}
        >
          <div className="progress-fill" style={{ width: `${ratio}%` }} />
        </div>
      </div>
      <form
        className="capture"
        onSubmit={(event) => {
          event.preventDefault();
          if (composing.current) return;
          void addTask();
        }}
      >
        <input
          ref={inputRef}
          type="text"
          className="capture-input"
          placeholder="Add a task..."
          aria-label="Add a task"
          value={title}
          maxLength={2000}
          autoComplete="off"
          autoCorrect="off"
          data-capture="task"
          onChange={(event) => setTitle(event.target.value)}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.nativeEvent.isComposing || composing.current)) {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
        />
        <button type="submit" className="icon-button primary" aria-label="Add task">
          <CornerDownLeft size={16} aria-hidden="true" />
        </button>
      </form>
      <div className="task-scroll" data-task-list>
        {visible.length === 0 ? (
          <p className="empty">{emptyCopy(all.length, search, taskFilter)}</p>
        ) : (
          <ul className="task-list">
            {visible.map((task) => (
              <TaskItem
                key={task.id}
                task={task}
                editing={editingTaskId === task.id}
                dragging={draggingId === task.id}
                dropTarget={dropTarget === task.id}
                menuOpen={menu?.type === 'task' && menu.id === task.id}
                priorityOpen={menu?.type === 'priority' && menu.id === task.id}
                statusOpen={menu?.type === 'status' && menu.id === task.id}
                onDragStart={() => {
                  setDraggingId(task.id);
                  setDropTarget(null);
                }}
                onDragEnd={() => {
                  setDraggingId(null);
                  setDropTarget(null);
                }}
                onToggle={(completed) => void dispatch({ type: 'updateTask', id: task.id, expectedRevision: task.revision, patch: { completed } })}
                onEdit={() => setEditingTaskId(task.id)}
                onCancelEdit={() => setEditingTaskId(null)}
                onCommitEdit={(next) => {
                  setEditingTaskId(null);
                  if (next.trim() && next.trim() !== task.title) {
                    void dispatch({ type: 'updateTask', id: task.id, expectedRevision: task.revision, patch: { title: next } });
                  }
                }}
                onDrop={(draggedId, targetId) => {
                  setDropTarget(null);
                  void reorder(moveBefore(visible.map((item) => item.id), draggedId, targetId));
                }}
                onHover={(id) => {
                  if (id && id === draggingId) return;
                  setDropTarget(id);
                }}
                onToggleMenu={() => setMenu(menu?.type === 'task' && menu.id === task.id ? null : { type: 'task', id: task.id })}
                onTogglePriority={() => setMenu(menu?.type === 'priority' && menu.id === task.id ? null : { type: 'priority', id: task.id })}
                onPriority={(priority) => {
                  setMenu(null);
                  void dispatch({ type: 'updateTask', id: task.id, expectedRevision: task.revision, patch: { priority } });
                }}
                onToggleStatus={() => setMenu(menu?.type === 'status' && menu.id === task.id ? null : { type: 'status', id: task.id })}
                onStatus={(status) => {
                  setMenu(null);
                  void dispatch({ type: 'updateTask', id: task.id, expectedRevision: task.revision, patch: { status } });
                }}
                onDelete={() => {
                  setMenu(null);
                  void dispatch({ type: 'deleteTask', id: task.id, expectedRevision: task.revision });
                }}
                onDetach={() => {
                  void dispatch({ type: 'updateTask', id: task.id, expectedRevision: task.revision, patch: { page: null } });
                }}
              />
            ))}
          </ul>
        )}
      </div>
      <div className="filters" role="radiogroup" aria-label="Task filter">
        {(['all', 'active', 'completed'] as const).map((filter) => (
          <button key={filter} type="button" role="radio" aria-checked={taskFilter === filter} onClick={() => useUIStore.getState().setTaskFilter(filter)}>
            {filter === 'all' ? 'All' : filter === 'active' ? 'Active' : 'Completed'}
          </button>
        ))}
        {progress.done > 0 && (
          <button type="button" className="danger ghost" onClick={() => setDialog({ type: 'clear-completed' })}>
            Clear completed
          </button>
        )}
      </div>
    </>
  );
}

function emptyCopy(total: number, search: string, filter: 'all' | 'active' | 'completed'): string {
  if (search.trim()) return 'No matching tasks.';
  if (total === 0) return 'No tasks yet. Type one above and press Enter.';
  if (filter === 'active') return 'No active tasks.';
  if (filter === 'completed') return 'No completed tasks.';
  return 'No tasks yet.';
}
