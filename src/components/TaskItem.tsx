import { CircleDot, Flag, GripVertical, MoreVertical } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import type { PageContext, Task } from '../types';
import { safeHttpUrl } from '../services/urls';

const PRIORITY_MENU_LABEL: Record<Task['priority'], string> = {
  none: 'No priority',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

const STATUS_MENU_LABEL: Record<Task['status'], string> = {
  none: 'No status',
  in_dev: 'In Dev',
  for_qa: 'For QA',
  backlog: 'Backlog',
  for_deployment: 'For Deployment',
};

const STATUS_OPTIONS: Task['status'][] = ['none', 'in_dev', 'for_qa', 'backlog', 'for_deployment'];

export function TaskItem({
  task,
  editing,
  dragging,
  dropTarget,
  menuOpen,
  priorityOpen,
  statusOpen,
  onToggle,
  onEdit,
  onCancelEdit,
  onCommitEdit,
  onDrop,
  onHover,
  onDragStart,
  onDragEnd,
  onToggleMenu,
  onTogglePriority,
  onPriority,
  onToggleStatus,
  onStatus,
  onDelete,
  onDetach,
}: {
  task: Task;
  editing: boolean;
  dragging: boolean;
  dropTarget: boolean;
  menuOpen: boolean;
  priorityOpen: boolean;
  statusOpen: boolean;
  onToggle: (completed: boolean) => void;
  onEdit: () => void;
  onCancelEdit: () => void;
  onCommitEdit: (title: string) => void;
  onDrop: (draggedId: string, targetId: string) => void;
  onHover: (id: string | null) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onToggleMenu: () => void;
  onTogglePriority: () => void;
  onPriority: (priority: Task['priority']) => void;
  onToggleStatus: () => void;
  onStatus: (status: Task['status']) => void;
  onDelete: () => void;
  onDetach: () => void;
}) {
  const [draft, setDraft] = useState(task.title);
  const actionsRef = useRef<HTMLDivElement>(null);
  const priorityRef = useRef<HTMLButtonElement>(null);
  const statusRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (editing) setDraft(task.title);
  }, [editing, task.title]);
  const link = task.page ? safeHttpUrl(task.page.url) : null;
  const className = `${task.completed ? 'task is-done' : 'task'}${dragging ? ' is-dragging' : ''}${dropTarget && !dragging ? ' is-drop-target' : ''}`;
  return (
    <li
      className={className}
      data-task-row={task.id}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        if (!dragging) onHover(task.id);
      }}
      onDragLeave={(event) => {
        const related = event.relatedTarget;
        if (related instanceof Node && event.currentTarget.contains(related)) return;
        onHover(null);
      }}
      onDrop={(event) => {
        event.preventDefault();
        const draggedId = event.dataTransfer.getData('application/x-rem-task') || event.dataTransfer.getData('text/plain');
        if (draggedId) onDrop(draggedId, task.id);
      }}
    >
      <input
        type="checkbox"
        checked={task.completed}
        aria-label={task.completed ? `Mark active: ${task.title}` : `Mark complete: ${task.title}`}
        onChange={(event) => onToggle(event.target.checked)}
      />
      <div className="task-main">
        {editing ? (
          <input
            className="task-title-input"
            aria-label={`Edit ${task.title}`}
            value={draft}
            autoFocus
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                setDraft(task.title);
                onCancelEdit();
              }
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                onCommitEdit(draft);
              }
            }}
            onBlur={() => onCommitEdit(draft)}
          />
        ) : (
          <button type="button" className="task-title" data-task-focus={task.id} onClick={onEdit}>
            {task.title}
          </button>
        )}
        {task.page && (
          <div className="task-meta">
            {link ? (
              <a className="page-link" href={link} target="_blank" rel="noreferrer noopener">
                {task.page.title || link}
              </a>
            ) : (
              <span>{task.page.title}</span>
            )}
            <button type="button" className="meta-action" onClick={onDetach}>
              Remove link
            </button>
          </div>
        )}
      </div>
      <div className="task-actions" ref={actionsRef} data-menu>
        <button
          ref={statusRef}
          type="button"
          className={`icon-button status-trigger status-${task.status}`}
          aria-label={`Set status for ${task.title}`}
          aria-expanded={statusOpen}
          onClick={onToggleStatus}
        >
          <CircleDot size={16} aria-hidden="true" />
        </button>
        <button
          ref={priorityRef}
          type="button"
          className={`icon-button priority-trigger priority-${task.priority}`}
          aria-label={`Set priority for ${task.title}`}
          aria-expanded={priorityOpen}
          onClick={onTogglePriority}
        >
          <Flag size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-button grip"
          draggable
          aria-label={`Reorder ${task.title}`}
          onDragStart={(event) => {
            event.dataTransfer.setData('application/x-rem-task', task.id);
            event.dataTransfer.setData('text/plain', task.id);
            event.dataTransfer.effectAllowed = 'move';
            const row = event.currentTarget.closest('li');
            if (row instanceof HTMLElement) {
              event.dataTransfer.setDragImage(row, 24, row.offsetHeight / 2);
            }
            onDragStart();
          }}
          onDragEnd={() => onDragEnd()}
        >
          <GripVertical size={16} aria-hidden="true" />
        </button>
        <div className="menu">
          <button type="button" className="icon-button" aria-label={`Task actions for ${task.title}`} aria-expanded={menuOpen} onClick={onToggleMenu}>
            <MoreVertical size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      <AnchoredPopover open={menuOpen} anchorRef={actionsRef} label={`Actions for ${task.title}`}>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onToggleMenu();
            onEdit();
          }}
        >
          Edit
        </button>
        <button type="button" role="menuitem" className="danger" onClick={onDelete}>
          Delete
        </button>
      </AnchoredPopover>
      <AnchoredPopover open={priorityOpen} anchorRef={priorityRef} label={`Priority for ${task.title}`}>
        {(['none', 'low', 'medium', 'high'] as const).map((priority) => (
          <button
            key={priority}
            type="button"
            role="menuitemradio"
            aria-checked={task.priority === priority}
            className={priority === 'none' ? undefined : `priority-${priority}`}
            onClick={() => onPriority(priority)}
          >
            {PRIORITY_MENU_LABEL[priority]}
          </button>
        ))}
      </AnchoredPopover>
      <AnchoredPopover open={statusOpen} anchorRef={statusRef} label={`Status for ${task.title}`}>
        {STATUS_OPTIONS.map((status) => (
          <button
            key={status}
            type="button"
            role="menuitemradio"
            aria-checked={task.status === status}
            className={status === 'none' ? undefined : `status-${status}`}
            onClick={() => onStatus(status)}
          >
            {STATUS_MENU_LABEL[status]}
          </button>
        ))}
      </AnchoredPopover>
    </li>
  );
}

function AnchoredPopover({
  open,
  anchorRef,
  label,
  children,
}: {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  label: string;
  children: ReactNode;
}) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' });

  useLayoutEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      const anchor = anchorRef.current;
      const popover = popoverRef.current;
      const panel = anchor?.closest('.rem-panel');
      if (!anchor || !popover || !(panel instanceof HTMLElement)) return;
      const panelRect = panel.getBoundingClientRect();
      const anchorRect = anchor.getBoundingClientRect();
      const margin = 8;
      const width = popover.offsetWidth;
      const height = popover.offsetHeight;
      let top = anchorRect.top - panelRect.top - height - 6;
      if (top < margin) top = anchorRect.bottom - panelRect.top + 6;
      let left = anchorRect.right - panelRect.left - width;
      left = Math.max(margin, Math.min(left, panelRect.width - width - margin));
      setStyle({ position: 'absolute', top, left, width, visibility: 'visible', zIndex: 20 });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, anchorRef, children]);

  if (!open) return null;
  const host = resolvePortalHost(anchorRef.current);
  return createPortal(
    <div
      ref={popoverRef}
      className="menu-popover menu-popover--anchored"
      style={style}
      role="menu"
      aria-label={label}
      data-menu
      onMouseDown={(event) => event.stopPropagation()}
    >
      {children}
    </div>,
    host,
  );
}

function resolvePortalHost(anchor: HTMLElement | null): HTMLElement {
  const panel = anchor?.closest('.rem-panel');
  if (panel instanceof HTMLElement) return panel;
  const root = anchor?.getRootNode();
  if (root instanceof ShadowRoot) {
    const fallback = root.querySelector('.rem-panel');
    if (fallback instanceof HTMLElement) return fallback;
  }
  return document.body;
}

export type { PageContext };