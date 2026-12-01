import { chromeLocalStore, StorageRepository, type ApplyResult } from '../services/storage';
import { isTrustedSender, parseClientMessage } from '../services/messages';
import { isOverlayBlocked } from '../services/urls';

const repo = new StorageRepository(chromeLocalStore());

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object' || (message as { target?: unknown }).target !== 'background') return;
  void handle((message as { message?: unknown }).message, sender).then(sendResponse);
  return true;
});

chrome.action.onClicked.addListener((tab) => {
  void toggleActiveTab(tab);
});

chrome.commands.onCommand.addListener((command) => {
  if (command !== 'toggle-rem') return;
  void activeTabInFocusedWindow().then((tab) => toggleActiveTab(tab));
});

async function handle(raw: unknown, sender: chrome.runtime.MessageSender): Promise<ApplyResult> {
  if (!isTrustedSender(sender, chrome.runtime.id)) {
    return { ok: false, error: 'unauthorized', message: 'Rejected an untrusted message.' };
  }
  const parsed = parseClientMessage(raw);
  if (!parsed) return { ok: false, error: 'invalid', message: 'Rejected a malformed message.' };
  switch (parsed.type) {
    case 'getState':
      return repo.getState();
    case 'dispatch':
      return repo.dispatch(parsed.action);
    case 'openStandalone':
      try {
        const windowId = await lastFocusedWindowId();
        await openStandalonePage(windowId);
      } catch (error) {
        return { ok: false, error: 'storage', message: error instanceof Error ? error.message : 'Could not open REM.' };
      }
      return repo.getState();
    case 'openShortcuts':
      return openShortcutSettings();
    case 'toggleActiveTab': {
      const tab = await activeTabInFocusedWindow();
      await toggleActiveTab(tab);
      return repo.getState();
    }
    default:
      return { ok: false, error: 'invalid', message: 'Rejected a malformed message.' };
  }
}

function isStandaloneTab(url: string | undefined): boolean {
  if (!url) return false;
  const standalone = chrome.runtime.getURL('standalone.html');
  return url === standalone || url.startsWith(`${standalone}#`);
}

async function activeTabInFocusedWindow(): Promise<chrome.tabs.Tab | undefined> {
  const window = await chrome.windows.getLastFocused({ populate: true, windowTypes: ['normal'] });
  const tab = window.tabs?.find((item) => item.active);
  if (tab?.id != null) return tab;
  const [fallback] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return fallback;
}

async function lastFocusedWindowId(): Promise<number | undefined> {
  const window = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
  return window.id;
}

async function toggleActiveTab(tab?: chrome.tabs.Tab): Promise<void> {
  const target = tab ?? (await activeTabInFocusedWindow());
  if (!target?.id) return;

  const windowId = target.windowId;
  if (isStandaloneTab(target.url)) {
    await openStandalonePage(windowId);
    return;
  }

  if (isOverlayBlocked(target.url)) {
    await openStandalonePage(windowId);
    return;
  }

  await toggleOverlay(target.id);
}

async function toggleOverlay(tabId: number): Promise<boolean> {
  if (await sendToggle(tabId)) return true;
  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: false },
      files: ['content.js'],
    });
  } catch {
    return false;
  }
  if (await sendToggle(tabId)) return true;
  await new Promise((resolve) => setTimeout(resolve, 50));
  return sendToggle(tabId);
}

async function sendToggle(tabId: number): Promise<boolean> {
  try {
    const response = (await chrome.tabs.sendMessage(tabId, { target: 'content', type: 'rem:toggle' })) as { ok?: boolean } | undefined;
    return response?.ok === true;
  } catch {
    return false;
  }
}

async function openStandalonePage(windowId?: number): Promise<void> {
  const url = chrome.runtime.getURL('standalone.html');
  const targetWindow = windowId ?? (await lastFocusedWindowId());
  if (targetWindow != null) {
    const tabs = await chrome.tabs.query({ windowId: targetWindow });
    const existing = tabs.find((tab) => isStandaloneTab(tab.url));
    if (existing?.id != null) {
      await chrome.tabs.update(existing.id, { active: true });
      return;
    }
    await chrome.tabs.create({ url, windowId: targetWindow, active: true });
    return;
  }
  await chrome.tabs.create({ url, active: true });
}

async function openShortcutSettings(): Promise<ApplyResult> {
  const current = await repo.getState();
  try {
    await chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  } catch (error) {
    return {
      ok: false,
      error: 'validation',
      message: error instanceof Error ? error.message : 'Open chrome://extensions/shortcuts in the address bar and assign a shortcut to Toggle REM.',
      ...(current.ok ? { state: current.state } : {}),
    };
  }
  return current;
}

const workerGlobal = globalThis as typeof globalThis & {
  __remToggleActiveTab?: (tab?: chrome.tabs.Tab) => Promise<void>;
};
workerGlobal.__remToggleActiveTab = toggleActiveTab;