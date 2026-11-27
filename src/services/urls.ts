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
