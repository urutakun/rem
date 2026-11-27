import { useEffect, useState } from 'react';

export interface KeyEventLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing: boolean;
}

export interface KeyContext {
  open: boolean;
  innerOpen: boolean;
  editingText: boolean;
  taskListFocused: boolean;
  noteFocused: boolean;
  mac: boolean;
}

export type KeyIntent =
  | { type: 'close-overlay' }
  | { type: 'close-inner' }
  | { type: 'tasks-tab' }
  | { type: 'notes-tab' }
  | { type: 'focus-search' }
  | { type: 'save-note' }
  | { type: 'move-task'; direction: -1 | 1 }
  | { type: 'reorder-task'; direction: -1 | 1 };

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const platform = navigator.platform || navigator.userAgent;
  return /Mac|iPhone|iPad/.test(platform);
}

export function modifierPressed(event: KeyEventLike, mac: boolean): boolean {
  return mac ? event.metaKey : event.ctrlKey;
}

export function intentFromKey(event: KeyEventLike, context: KeyContext): KeyIntent | null {
  if (!context.open || event.isComposing) return null;
  if (event.key === 'Escape') return context.innerOpen ? { type: 'close-inner' } : { type: 'close-overlay' };
  if (context.innerOpen) return null;

  const modified = modifierPressed(event, context.mac);
  if (modified && event.shiftKey && !event.altKey && event.code === 'Digit1') return { type: 'tasks-tab' };
  if (modified && event.shiftKey && !event.altKey && event.code === 'Digit2') return { type: 'notes-tab' };
  if (modified && !event.shiftKey && !event.altKey && (event.key.toLowerCase() === 'f' || event.code === 'KeyF')) {
    return { type: 'focus-search' };
  }
  if (modified && !event.shiftKey && !event.altKey && event.key === 'Enter' && context.noteFocused) {
    return { type: 'save-note' };
  }
  if (context.editingText) return null;
  if (!context.taskListFocused || modified || event.shiftKey) return null;
  if (event.altKey && event.key === 'ArrowUp') return { type: 'reorder-task', direction: -1 };
  if (event.altKey && event.key === 'ArrowDown') return { type: 'reorder-task', direction: 1 };
  if (!event.altKey && event.key === 'ArrowUp') return { type: 'move-task', direction: -1 };
  if (!event.altKey && event.key === 'ArrowDown') return { type: 'move-task', direction: 1 };
  return null;
}

export function formatShortcutHint(shortcut: string): string {
  if (!shortcut) return 'No shortcut assigned';
  return shortcut.replace(/Period/g, '.').split('+').join(' + ');
}

export async function readToggleShortcut(): Promise<string | null> {
  const commandsApi = globalThis.chrome?.commands;
  if (!commandsApi?.getAll) return null;
  try {
    const commands = await commandsApi.getAll();
    const toggle = commands.find((command) => command.name === 'toggle-rem');
    if (!toggle) return null;
    return toggle.shortcut ?? '';
  } catch {
    return null;
  }
}

export function useToggleShortcut(): { loaded: boolean; shortcut: string } {
  const [state, setState] = useState<{ loaded: boolean; shortcut: string }>({ loaded: false, shortcut: '' });
  useEffect(() => {
    let cancelled = false;
    void readToggleShortcut().then((shortcut) => {
      if (!cancelled) setState({ loaded: true, shortcut: shortcut ?? '' });
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}
