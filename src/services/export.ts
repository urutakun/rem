import type { Note, REMState, Task } from '../types';
import { notesForList, tasksForList } from './storage';
import { safeHttpUrl } from './urls';

export function listToMarkdown(state: REMState, listId: string): string {
  const list = state.lists.find((item) => item.id === listId);
  if (!list) return '';
  const lines = [`# ${singleLine(list.name)}`, '', '## Tasks', ''];
  for (const task of tasksForList(state, listId)) {
    lines.push(taskLine(task));
    if (task.page) {
      const url = safeHttpUrl(task.page.url);
      if (task.page.title && task.page.title !== task.page.url) lines.push(`  ${singleLine(task.page.title)}`);
      if (url) lines.push(`  ${url}`);
    }
  }
  lines.push('', '## Notes', '');
  for (const note of [...notesForList(state, listId)].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))) {
    lines.push(...noteBlock(note));
  }
  return `${lines.join('\n').replace(/\n+$/, '')}\n`;
}

export function toBackupJson(state: REMState, exportedAt = new Date().toISOString()): string {
  return JSON.stringify({ kind: 'rem.backup', exportedAt, state }, null, 2);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function downloadText(filename: string, text: string, type: string, parent?: ParentNode | null): boolean {
  try {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = 'noopener';
    const host = parent ?? document.body;
    host.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}

const STATUS_LABELS: Record<Task['status'], string> = {
  none: '',
  in_dev: 'In Dev',
  for_qa: 'For QA',
  backlog: 'Backlog',
  for_deployment: 'For Deployment',
};

function taskLine(task: Task): string {
  const box = task.completed ? 'x' : ' ';
  const priority = task.priority === 'none' ? '' : ` (${task.priority})`;
  const status = task.status === 'none' ? '' : ` [${STATUS_LABELS[task.status]}]`;
  return `- [${box}] ${singleLine(task.title)}${priority}${status}`;
}

function noteBlock(note: Note): string[] {
  return [`### ${singleLine(note.title) || 'Untitled'}`, '', note.content, ''];
}

function singleLine(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}
