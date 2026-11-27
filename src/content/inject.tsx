import { createRoot } from 'react-dom/client';
import theme from '../styles/theme.css?inline';
import { RemPanel } from '../components/RemPanel';

const HOST_TAG = 'rem-notepad';

if (window.top === window) boot();

function boot(): void {
  const scope = globalThis as typeof globalThis & { __remContentApi__?: ContentApi };
  if (scope.__remContentApi__) {
    scope.__remContentApi__.toggle();
    return;
  }
  const api = mount();
  scope.__remContentApi__ = api;
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const command = message as { target?: string; type?: string } | undefined;
    if (!command || command.target !== 'content' || command.type !== 'rem:toggle') return;
    api.toggle();
    sendResponse({ ok: true });
    return true;
  });
  api.open();
}

interface ContentApi {
  open(): void;
  close(): void;
  toggle(): void;
}

function mount(): ContentApi {
  const host = ensureHost();
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  if (!shadow.querySelector('[data-rem-style]')) {
    const style = document.createElement('style');
    style.dataset.remStyle = 'true';
    style.textContent = theme;
    shadow.append(style);
  }
  let mountPoint = shadow.querySelector<HTMLElement>('#rem-mount');
  if (!mountPoint) {
    mountPoint = document.createElement('div');
    mountPoint.id = 'rem-mount';
    shadow.append(mountPoint);
  }
  const root = createRoot(mountPoint);
  let open = false;
  let previouslyFocused: HTMLElement | null = null;

  const api: ContentApi = {
    open() {
      if (open) return;
      previouslyFocused = focusTarget(host);
      open = true;
      render();
    },
    close() {
      if (!open) return;
      const restore = document.activeElement === host ? previouslyFocused : null;
      open = false;
      previouslyFocused = null;
      render();
      if (restore?.isConnected) queueMicrotask(() => restore.focus());
    },
    toggle() {
      if (open) api.close();
      else api.open();
    },
  };

  function render(): void {
    applyHost(host, open);
    root.render(
      open ? (
        <RemPanel mode="overlay" onRequestClose={() => api.close()} />
      ) : null,
    );
  }

  return api;
}

function ensureHost(): HTMLElement {
  const existing = document.querySelector(HOST_TAG);
  if (existing instanceof HTMLElement) return existing;
  const host = document.createElement(HOST_TAG);
  document.documentElement.append(host);
  return host;
}

function focusTarget(host: HTMLElement): HTMLElement | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === host || host.contains(active)) return null;
  return active;
}

function applyHost(host: HTMLElement, open: boolean): void {
  const set = (property: string, value: string) => host.style.setProperty(property, value, 'important');
  set('all', 'initial');
  set('position', 'fixed');
  set('z-index', '2147483646');
  set('top', open ? '16px' : '0');
  set('right', open ? '16px' : '0');
  set('width', open ? 'min(420px, calc(100vw - 32px))' : '0');
  set('height', open ? 'min(640px, calc(100dvh - 32px))' : '0');
  set('margin', '0');
  set('padding', '0');
  set('border', '0');
  set('background', 'transparent');
  set('pointer-events', 'none');
  set('display', open ? 'block' : 'none');
}
