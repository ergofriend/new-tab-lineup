import type { Language } from '../language';
import { normalizeDedupUrl } from '../search';
import { browser, type Browser } from 'wxt/browser';
import type {
  BookmarkBarItem,
  BookmarkEntry,
  ClosedTabEntry,
  HistoryEntry,
  OpenTabEntry,
  PageLink,
  TopSiteEntry,
  UnifiedEntry,
} from '../types';

const NEW_TAB_URL_PREFIXES = ['chrome://newtab', 'edge://newtab', 'brave://newtab', 'about:newtab'];

export function getDisplayLanguage(preference: string | null): Language {
  if (preference === 'ja' || preference === 'en') return preference;
  try {
    const locale = browser.i18n.getUILanguage();
    return /^ja(?:[-_]|$)/i.test(locale) ? 'ja' : 'en';
  } catch {
    return 'en';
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

function getOwnNewTabUrl(): string | null {
  try {
    return browser.runtime.getURL('/newtab.html');
  } catch {
    return null;
  }
}

export function isNewTabUrl(url: string): boolean {
  if (NEW_TAB_URL_PREFIXES.some((prefix) => url.startsWith(prefix))) {
    return true;
  }
  const ownUrl = getOwnNewTabUrl();
  return ownUrl !== null && url.startsWith(ownUrl);
}

export function getFaviconUrl(pageUrl: string, fallbackUrl?: string): string {
  const supportsChromeFavicon =
    import.meta.env.CHROME || import.meta.env.EDGE || import.meta.env.OPERA;

  if (supportsChromeFavicon) {
    try {
      const params = new URLSearchParams({ pageUrl, size: '32' });
      return new URL(`_favicon/?${params.toString()}`, browser.runtime.getURL('/')).href;
    } catch {
      return fallbackUrl ?? '';
    }
  }
  return fallbackUrl ?? '';
}

export type BookmarkNode = Browser.bookmarks.BookmarkTreeNode;
export type BookmarkFolder = BookmarkNode & { children: BookmarkNode[] };
export interface BookmarkRoot {
  folder: BookmarkFolder;
  source: string;
}

export function isFolder(node: BookmarkNode): node is BookmarkFolder {
  return !node.url && Array.isArray(node.children);
}

// A moved or removed folder leaves the path at its closest surviving parent.
export function resolveFolderPath(root: BookmarkFolder, childIds: readonly string[]) {
  const folders = [root];
  for (const id of childIds) {
    const parent = folders[folders.length - 1];
    const next = parent.children.find((child) => child.id === id);
    if (!next || !isFolder(next)) break;
    folders.push(next);
  }
  return folders;
}

// Each browser supplies its own permanent roots (toolbar, menu, other, mobile…).
export function bookmarkFolders(tree: readonly BookmarkNode[]): BookmarkRoot[] {
  return (tree[0]?.children ?? []).flatMap((root) =>
    (root.children ?? []).filter(isFolder).map((folder) => ({ folder, source: root.title })),
  );
}

export function flattenBookmarks(nodes: readonly BookmarkNode[]): BookmarkEntry[] {
  const stack = nodes.toReversed();
  const entries: BookmarkEntry[] = [];
  while (stack.length) {
    const node = stack.pop();
    if (!node) continue;
    // Only the search index excludes blocked links. Cards and the bar still show them.
    if (node.url && isNavigableUrl(node.url))
      entries.push({ kind: 'bookmark', title: node.title || formatHost(node.url), url: node.url });
    else if (node.children) {
      for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
    }
  }
  return entries;
}

function findBookmarksBarNode(
  tree: readonly Browser.bookmarks.BookmarkTreeNode[],
): Browser.bookmarks.BookmarkTreeNode | undefined {
  const rootChildren = tree[0]?.children;
  if (!rootChildren || rootChildren.length === 0) return undefined;

  return (
    rootChildren.find(
      (node) =>
        ('folderType' in node && node.folderType === 'bookmarks-bar') ||
        node.id === '1' ||
        node.id === 'toolbar_____',
    ) ?? rootChildren[0]
  );
}

export function extractBookmarksBar(
  tree: readonly Browser.bookmarks.BookmarkTreeNode[],
): BookmarkBarItem[] {
  const barNode = findBookmarksBarNode(tree);
  const children = barNode?.children ?? [];
  const items: BookmarkBarItem[] = [];

  for (const child of children) {
    if (!child.url) continue;
    items.push({
      id: child.id,
      title: child.title || formatHost(child.url),
      url: child.url,
    });
  }
  return items;
}

export async function fetchOpenTabs(): Promise<OpenTabEntry[]> {
  const tabs = await browser.tabs.query({});
  const entries: OpenTabEntry[] = [];

  for (const tab of tabs) {
    if (tab.id === undefined || !tab.url || isNewTabUrl(tab.url)) continue;
    entries.push({
      kind: 'tab',
      title: tab.title || formatHost(tab.url),
      url: tab.url,
      tabId: tab.id,
      windowId: tab.windowId,
      favIconUrl: tab.favIconUrl,
    });
  }
  return entries;
}

// Window titles follow the page's live language. The omnibox uses the browser locale
// and can run in a background worker without loading the UI.
export async function fetchClosedTabs(readLanguage: () => Language): Promise<ClosedTabEntry[]> {
  const sessions = await browser.sessions.getRecentlyClosed({
    maxResults: browser.sessions.MAX_SESSION_RESULTS ?? 25,
  });
  const entries: ClosedTabEntry[] = [];

  for (const session of sessions) {
    if (session.tab?.url && session.tab.sessionId && !isNewTabUrl(session.tab.url)) {
      entries.push({
        kind: 'closed',
        title: session.tab.title || formatHost(session.tab.url),
        url: session.tab.url,
        sessionId: session.tab.sessionId,
        favIconUrl: session.tab.favIconUrl,
      });
    } else if (session.window?.tabs && session.window.sessionId) {
      const representative =
        session.window.tabs.find((tab) => tab.url && !isNewTabUrl(tab.url)) ??
        session.window.tabs.find((tab) => tab.url);

      if (representative?.url) {
        const count = session.window.tabs.length;
        const title = representative.title || formatHost(representative.url);
        entries.push({
          kind: 'closed',
          get title() {
            const label =
              readLanguage() === 'ja'
                ? count + '個のタブ'
                : count + (count === 1 ? ' tab' : ' tabs');
            return `${label} (${title})`;
          },
          url: representative.url,
          sessionId: session.window.sessionId,
          favIconUrl: representative.favIconUrl,
        });
      }
    }
  }
  return entries;
}

export function supportsTopSitesLimit(): boolean {
  return import.meta.env.BROWSER === 'firefox';
}

export async function fetchTopSites(limit = 12): Promise<TopSiteEntry[]> {
  // WXT types the shared API with Chrome's signature; Firefox also accepts options.
  const firefoxTopSites: {
    get(options: { limit: number }): Promise<{ url: string; title: string }[]>;
  } = browser.topSites;
  const sites = supportsTopSitesLimit()
    ? await firefoxTopSites.get({ limit })
    : await browser.topSites.get();
  return sites
    .filter((site) => isNavigableUrl(site.url))
    .slice(0, limit)
    .map((site) => ({
      kind: 'top',
      title: site.title || formatHost(site.url),
      url: site.url,
    }));
}

export async function fetchBookmarks() {
  const tree = await browser.bookmarks.getTree();
  return {
    allBookmarks: flattenBookmarks(tree),
    bookmarksBar: extractBookmarksBar(tree),
    folders: bookmarkFolders(tree),
  };
}

export async function bookmarkShortcut() {
  try {
    return (await browser.runtime.getPlatformInfo()).os === 'mac'
      ? '⌘ + Shift + O'
      : 'Ctrl + Shift + O';
  } catch {
    return 'Windows/Linux: Ctrl + Shift + O · macOS: ⌘ + Shift + O';
  }
}

export async function searchHistory(query: string, maxResults = 15): Promise<HistoryEntry[]> {
  try {
    const items = await browser.history.search({
      text: query,
      maxResults,
      startTime: 0,
    });

    const entries: HistoryEntry[] = [];
    for (const item of items) {
      if (!item.url || !isNavigableUrl(item.url)) continue;
      entries.push({
        kind: 'history',
        title: item.title || formatHost(item.url),
        url: item.url,
      });
    }
    return entries;
  } catch {
    return [];
  }
}

export type OpenEntryResult = { ok: true } | { ok: false; reason: 'file-url-blocked' | 'failed' };

async function findMatchingOpenTab(url: string): Promise<OpenTabEntry | undefined> {
  try {
    const normalized = normalizeDedupUrl(url);
    const tabs = await fetchOpenTabs();
    return tabs.find((tab) => normalizeDedupUrl(tab.url) === normalized);
  } catch {
    return undefined;
  }
}

export async function activateOpenTab(tabId: number, windowId?: number): Promise<void> {
  await browser.tabs.update(tabId, { active: true });
  if (windowId !== undefined) {
    try {
      await browser.windows.update(windowId, { focused: true });
    } catch {
      // Focusing the window is best-effort once the target tab is active.
    }
  }
}

export async function openEntry(
  entry: UnifiedEntry,
  options: { openInNewTab?: boolean } = {},
): Promise<OpenEntryResult> {
  try {
    if (entry.kind === 'tab') {
      await activateOpenTab(entry.tabId, entry.windowId);
      return { ok: true };
    }

    if (entry.kind === 'closed') {
      await browser.sessions.restore(entry.sessionId);
      return { ok: true };
    }

    if (!isNavigableUrl(entry.url)) return { ok: false, reason: 'failed' };
    if (isFileUrl(entry.url)) {
      const openMatch = await findMatchingOpenTab(entry.url);
      if (openMatch) {
        try {
          await activateOpenTab(openMatch.tabId, openMatch.windowId);
          return { ok: true };
        } catch {
          // Fall through to opening the URL directly if the tab is no longer available.
        }
      }
    }

    if (options.openInNewTab) {
      await browser.tabs.create({ url: entry.url, active: false });
      return { ok: true };
    }

    await browser.tabs.update({ url: entry.url });
    return { ok: true };
  } catch {
    if (
      entry.kind !== 'tab' &&
      entry.kind !== 'closed' &&
      !options.openInNewTab &&
      isHttpUrl(entry.url) &&
      typeof window !== 'undefined'
    ) {
      window.location.assign(entry.url);
      return { ok: true };
    }
    return {
      ok: false,
      reason: entry.kind !== 'tab' && isFileUrl(entry.url) ? 'file-url-blocked' : 'failed',
    };
  }
}

export async function closeTab(tabId: number): Promise<boolean> {
  try {
    await browser.tabs.remove(tabId);
    return true;
  } catch {
    return false;
  }
}

const pageLimitKey = 'saved-page-limit';
export type PageLimit = 3 | 5 | 10;
const legacyContentsKey = 'saved-contents';
const fallbackPrefix = 'clean-new-tab:';
const legacyFolderPrefix = 'saved-category:';
const legacyOrder = 'saved-folder-order';

export interface LegacyFolder {
  source: 'extension' | 'web';
  id: string;
  name: string;
  tabs: PageLink[];
  incomplete: boolean;
  snapshot: string;
}

function isLegacyRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function parseStored(value: string) {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

async function readLegacySource(source: LegacyFolder['source']) {
  const data = new Map<string, unknown>();
  if (source === 'extension') {
    const local = browser.storage?.local;
    if (!local) return [];
    const keys =
      typeof local.getKeys === 'function'
        ? (await local.getKeys()).filter((key) => key.startsWith(legacyFolderPrefix))
        : null;
    if (keys?.length === 0) return [];
    const records = await local.get(keys ? [...keys, legacyOrder] : null);
    for (const [key, value] of Object.entries(records))
      if (key.startsWith(legacyFolderPrefix) || key === legacyOrder) data.set(key, value);
  } else {
    const storage = window.localStorage;
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (
        !key?.startsWith(fallbackPrefix + legacyFolderPrefix) &&
        key !== fallbackPrefix + legacyOrder
      )
        continue;
      const raw = storage.getItem(key);
      if (raw !== null) data.set(key.slice(fallbackPrefix.length), raw);
    }
  }
  const decode = (value: unknown) =>
    source === 'web' && typeof value === 'string' ? parseStored(value) : value;
  const order = decode(data.get(legacyOrder));
  const positions = new Map<string, number>();
  if (Array.isArray(order))
    order.forEach((id, index) => {
      if (typeof id === 'string') positions.set(id, index);
    });
  const folders = [];
  for (const [key, raw] of data) {
    if (!key.startsWith(legacyFolderPrefix) || raw === undefined) continue;
    const id = key.slice(legacyFolderPrefix.length);
    const value = decode(raw);
    const record: Record<string, unknown> = isLegacyRecord(value) ? value : {};
    const tabs: PageLink[] = [];
    if (Array.isArray(record.tabs))
      for (const tab of record.tabs) {
        if (isLegacyRecord(tab) && typeof tab.url === 'string' && tab.url.trim())
          tabs.push({ title: typeof tab.title === 'string' ? tab.title : '', url: tab.url });
      }
    folders.push({
      source,
      id,
      name: typeof record.name === 'string' ? record.name.trim() : '',
      tabs,
      incomplete:
        !Array.isArray(record.tabs) ||
        tabs.length !== record.tabs.length ||
        typeof record.name !== 'string',
      snapshot: JSON.stringify(raw),
      created: typeof record.created === 'number' ? record.created : 0,
    });
  }
  return folders.toSorted(
    (a, b) =>
      (positions.get(a.id) ?? Infinity) - (positions.get(b.id) ?? Infinity) ||
      b.created - a.created ||
      a.id.localeCompare(b.id),
  );
}

export async function loadLegacyFolders() {
  const results = await Promise.allSettled([
    readLegacySource('extension'),
    readLegacySource('web'),
  ]);
  return {
    folders: results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])),
    failed: results.some((r) => r.status === 'rejected'),
  };
}

// As in the original storage format, order is only a hint. Never rewrite a shared index on deletion.
export async function deleteLegacyFolder(folder: LegacyFolder) {
  const key = legacyFolderPrefix + folder.id;
  await navigator.locks.request(key, async () => {
    if (folder.source === 'web') {
      const storage = window.localStorage;
      const raw = storage.getItem(fallbackPrefix + key);
      if (raw === null || JSON.stringify(raw) !== folder.snapshot)
        throw new Error('Folder changed');
      storage.removeItem(fallbackPrefix + key);
    } else {
      const local = browser.storage.local;
      const current = await local.get(key);
      if (JSON.stringify(current[key]) !== folder.snapshot) throw new Error('Folder changed');
      await local.remove(key);
    }
  });
}

export async function savePageLimit(limit: PageLimit) {
  const key = fallbackPrefix + pageLimitKey;
  const local = browser.storage?.local;
  if (!local || window.localStorage.getItem(key) !== null)
    window.localStorage.setItem(key, JSON.stringify(limit));
  else await local.set({ [pageLimitKey]: limit });
}

function readPreference(key: string, stored: unknown): unknown {
  const raw = window.localStorage.getItem(fallbackPrefix + key);
  if (raw === null) return stored;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return stored;
  }
}

export async function loadPageLimit(): Promise<PageLimit> {
  // A missing key inherits the old mode. An explicit null uses the default.
  const saved = await browser.storage?.local?.get([pageLimitKey, legacyContentsKey]);
  const limit = readPreference(pageLimitKey, saved?.[pageLimitKey]);
  if (limit === 3 || limit === 5 || limit === 10) return limit;
  if (limit === 'all') return 10;
  if (
    limit === undefined &&
    readPreference(legacyContentsKey, saved?.[legacyContentsKey]) === 'always'
  )
    return 10;
  return 5;
}

export function onPageLimitChanged(refresh: () => void) {
  browser.storage?.onChanged?.addListener((changes, area) => {
    const change = changes[pageLimitKey];
    // Firefox may report unchanged keys.
    if (area === 'local' && change && change.newValue !== change.oldValue) refresh();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key === fallbackPrefix + pageLimitKey) refresh();
  });
}
