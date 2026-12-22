export function normalizeDedupUrl(rawUrl: string): string {
  try {
    return new URL(rawUrl).href;
  } catch {
    return rawUrl;
  }
}

function displayPath(pathname: string) {
  try {
    return decodeURI(pathname);
  } catch {
    // A malformed escape should not prevent displaying the host.
    return pathname;
  }
}

export function formatHost(rawUrl: string, { decodePath = false } = {}): string {
  try {
    const { protocol, href, host, pathname } = new URL(rawUrl);
    if (protocol === 'file:') return href;
    if (pathname === '/') return host;
    return host + (decodePath ? displayPath(pathname) : pathname);
  } catch {
    return rawUrl;
  }
}

const navigableProtocols = new Set([
  'https:',
  'http:',
  'file:',
  'about:',
  'chrome:',
  'edge:',
  'brave:',
]);

function protocolOf(rawUrl: string) {
  try {
    return new URL(rawUrl).protocol;
  } catch {
    return '';
  }
}

// Use the same scheme policy for rendered links, bulk opens and omnibox results.
export function isNavigableUrl(rawUrl: string): boolean {
  return navigableProtocols.has(protocolOf(rawUrl));
}

export function isHttpUrl(rawUrl: string): boolean {
  const protocol = protocolOf(rawUrl);
  return protocol === 'http:' || protocol === 'https:';
}

export function isFileUrl(rawUrl: string): boolean {
  return protocolOf(rawUrl) === 'file:';
}
