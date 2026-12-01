import { describe, expect, it } from 'vitest';
import { isTrustedSender, parseClientMessage } from '../../src/services/messages';
import { intentFromKey, formatShortcutHint, type KeyEventLike } from '../../src/hooks/useKeyboard';
import { isEmptyBrowserTab, isHttpPage, isOverlayBlocked, safeHttpUrl } from '../../src/services/urls';

const baseKey = (overrides: Partial<KeyEventLike> = {}): KeyEventLike => ({
  key: '',
  code: '',
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  isComposing: false,
  ...overrides,
});

describe('messages and shortcuts', () => {
  it('rejects malformed messages and accepts a task dispatch', () => {
    expect(parseClientMessage(null)).toBeNull();
    expect(parseClientMessage({ type: 'dispatch', action: { type: 'createTask', title: 'Missing list' } })).toBeNull();
    expect(parseClientMessage({ type: 'dispatch', action: { type: 'createTask', listId: 'inbox', title: 'Ship' } })?.type).toBe('dispatch');
    expect(parseClientMessage({ type: 'getState' })).toEqual({ type: 'getState' });
  });

  it('trusts only this extension and http content scripts', () => {
    expect(isTrustedSender({ id: 'abc', url: 'chrome-extension://abc/standalone.html' }, 'abc')).toBe(true);
    expect(isTrustedSender({ id: 'abc', url: 'https://example.com', tab: { id: 1 } }, 'abc')).toBe(true);
    expect(isTrustedSender({ id: 'abc', url: 'https://example.com' }, 'abc')).toBe(false);
    expect(isTrustedSender({ id: 'other', url: 'chrome-extension://other/standalone.html' }, 'abc')).toBe(false);
    expect(isTrustedSender({ id: 'abc', url: 'javascript:alert(1)', tab: { id: 1 } }, 'abc')).toBe(false);
  });

  it('ignores keys while closed, composing, or editing text', () => {
    const closed = intentFromKey(baseKey({ key: 'Escape', code: 'Escape' }), { open: false, innerOpen: false, editingText: false, taskListFocused: false, noteFocused: false, mac: false });
    expect(closed).toBeNull();
    const composing = intentFromKey(baseKey({ key: 'Enter', code: 'Enter', isComposing: true }), { open: true, innerOpen: false, editingText: true, taskListFocused: false, noteFocused: true, mac: false });
    expect(composing).toBeNull();
    const typing = intentFromKey(baseKey({ key: 'ArrowDown', code: 'ArrowDown' }), { open: true, innerOpen: false, editingText: true, taskListFocused: true, noteFocused: false, mac: false });
    expect(typing).toBeNull();
  });

  it('maps REM shortcuts and uses the command key on macOS', () => {
    const context = { open: true, innerOpen: false, editingText: false, taskListFocused: true, noteFocused: true, mac: false };
    expect(intentFromKey(baseKey({ key: 'Escape', code: 'Escape' }), context)).toEqual({ type: 'close-overlay' });
    expect(intentFromKey(baseKey({ key: 'Escape', code: 'Escape' }), { ...context, innerOpen: true })).toEqual({ type: 'close-inner' });
    expect(intentFromKey(baseKey({ key: '!', code: 'Digit1', ctrlKey: true, shiftKey: true }), context)).toEqual({ type: 'tasks-tab' });
    expect(intentFromKey(baseKey({ key: '@', code: 'Digit2', ctrlKey: true, shiftKey: true }), context)).toEqual({ type: 'notes-tab' });
    expect(intentFromKey(baseKey({ key: 'f', code: 'KeyF', ctrlKey: true }), context)).toEqual({ type: 'focus-search' });
    expect(intentFromKey(baseKey({ key: 'f', code: 'KeyF', metaKey: true }), context)).toBeNull();
    expect(intentFromKey(baseKey({ key: 'f', code: 'KeyF', metaKey: true }), { ...context, mac: true })).toEqual({ type: 'focus-search' });
    expect(intentFromKey(baseKey({ key: 'ArrowDown', code: 'ArrowDown' }), context)).toEqual({ type: 'move-task', direction: 1 });
    expect(intentFromKey(baseKey({ key: 'ArrowUp', code: 'ArrowUp', altKey: true }), context)).toEqual({ type: 'reorder-task', direction: -1 });
    expect(intentFromKey(baseKey({ key: 'Enter', code: 'Enter', ctrlKey: true }), context)).toEqual({ type: 'save-note' });
    expect(formatShortcutHint('Ctrl+Shift+Period')).toBe('Ctrl + Shift + .');
    expect(formatShortcutHint('')).toBe('No shortcut assigned');
  });

  it('allows only http and https links', () => {
    expect(safeHttpUrl('https://example.com/a')).toBe('https://example.com/a');
    expect(safeHttpUrl('http://localhost:4173/')).toBe('http://localhost:4173/');
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpUrl('data:text/html,hi')).toBeNull();
    expect(safeHttpUrl('https://user:pass@example.com')).toBeNull();
    expect(isHttpPage('https://example.com')).toBe(true);
    expect(isHttpPage('chrome://extensions')).toBe(false);
    expect(isHttpPage(undefined)).toBe(false);
    expect(isEmptyBrowserTab('about:blank')).toBe(true);
    expect(isEmptyBrowserTab('chrome://newtab/')).toBe(true);
    expect(isEmptyBrowserTab('chrome://version')).toBe(false);
    expect(isEmptyBrowserTab(undefined)).toBe(true);
    expect(isOverlayBlocked('chrome://extensions')).toBe(true);
    expect(isOverlayBlocked('chrome-extension://abc/page.html')).toBe(true);
    expect(isOverlayBlocked('https://example.com')).toBe(false);
    expect(isOverlayBlocked('about:blank')).toBe(false);
    expect(isOverlayBlocked('file:///tmp/a.html')).toBe(false);
    expect(isOverlayBlocked('data:text/html,hi')).toBe(false);
  });
});
