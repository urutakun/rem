import type { ApplyResult } from './storage';
import { parseAction, parseState } from './storage';
import { STORAGE_KEY, type REMState } from '../types';
import { isHttpPage } from './urls';

export type ClientMessage =
  | { type: 'getState' }
  | { type: 'dispatch'; action: NonNullable<ReturnType<typeof parseAction>> }
  | { type: 'openStandalone' }
  | { type: 'openShortcuts' }
  | { type: 'toggleActiveTab' };

export function parseClientMessage(value: unknown): ClientMessage | null {
  const record = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  if (!record || typeof record.type !== 'string') return null;
  switch (record.type) {
    case 'getState':
    case 'openStandalone':
    case 'openShortcuts':
    case 'toggleActiveTab':
      return { type: record.type };
    case 'dispatch': {
      const action = parseAction(record.action);
      return action ? { type: 'dispatch', action } : null;
    }
    default:
      return null;
  }
}

export function isTrustedSender(sender: { id?: string; url?: string; tab?: unknown }, extensionId: string): boolean {
  if (!sender.id || sender.id !== extensionId) return false;
  const url = sender.url ?? '';
  if (url.startsWith(`chrome-extension://${extensionId}/`)) return true;
  return Boolean(sender.tab) && isHttpPage(url);
}

export async function sendToBackground(message: ClientMessage): Promise<ApplyResult> {
  const response: unknown = await chrome.runtime.sendMessage({ target: 'background', message });
  if (!isApplyResult(response)) {
    return { ok: false, error: 'invalid', message: 'Unexpected response from storage.' };
  }
  return response;
}

export function watchStorage(onState: (state: REMState) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area !== 'local' || !Object.prototype.hasOwnProperty.call(changes, STORAGE_KEY)) return;
    const parsed = parseState(changes[STORAGE_KEY]?.newValue);
    if (parsed.ok) onState(parsed.state);
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

function isApplyResult(value: unknown): value is ApplyResult {
  if (!value || typeof value !== 'object') return false;
  const record = value as { ok?: unknown; message?: unknown; state?: unknown };
  if (record.ok === true) return Boolean(record.state) && typeof record.state === 'object';
  return record.ok === false && typeof record.message === 'string';
}
