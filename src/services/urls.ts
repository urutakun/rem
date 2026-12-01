const HTTP_PROTOCOLS = new Set(['http:', 'https:']);

export function safeHttpUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (!HTTP_PROTOCOLS.has(url.protocol)) return null;
    if (url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function isHttpPage(value: string | undefined): boolean {
  if (!value) return false;
  try {
    return HTTP_PROTOCOLS.has(new URL(value).protocol);
  } catch {
    return false;
  }
}

/** Browser-internal URLs where content scripts cannot run; use standalone instead. */
export function isOverlayBlocked(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const protocol = new URL(value).protocol;
    return protocol === 'chrome:' || protocol === 'chrome-extension:' || protocol === 'edge:' || protocol === 'brave:' || protocol === 'devtools:';
  } catch {
    return false;
  }
}

/** Blank or built-in “new tab” pages where overlay cannot run; toggle should not steal the tab. */
export function isEmptyBrowserTab(value: string | undefined): boolean {
  if (!value) return true;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'about:blank' || normalized.startsWith('about:newtab')) return true;
  if (/^chrome:\/\/newtab\/?/.test(normalized)) return true;
  if (/^chrome:\/\/new-tab-page\/?/.test(normalized)) return true;
  if (/^edge:\/\/newtab\/?/.test(normalized)) return true;
  if (/^brave:\/\/newtab\/?/.test(normalized)) return true;
  return false;
}
