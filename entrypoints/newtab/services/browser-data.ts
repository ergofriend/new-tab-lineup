import { quantity, t } from '../language';
import { normalizeDedupUrl } from '../search';
import { browser, type Browser } from 'wxt/browser';
import type {
  BookmarkBarItem,
  BookmarkEntry,
  ClosedTabEntry,
  DashboardSnapshot,
  ContentsMode,
  SavedCategory,
  HistoryEntry,
  OpenTabEntry,
  TopSiteEntry,
  UnifiedEntry,
} from '../types';

const NEW_TAB_URL_PREFIXES = ['chrome://newtab', 'edge://newtab', 'brave://newtab', 'about:newtab'];

export function formatHost(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'file:') {
      return parsed.href;
    }
    return parsed.host + (parsed.pathname !== '/' ? parsed.pathname : '');
  } catch {
    return rawUrl;
  }
}

export function isHttpUrl(rawUrl: string): boolean {
  try {
    const { protocol } = new URL(rawUrl);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

export function isFileUrl(rawUrl: string): boolean {
  try {
    return new URL(rawUrl).protocol === 'file:';
  } catch {
    return false;
  }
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

export function flattenBookmarks(
  nodes: readonly Browser.bookmarks.BookmarkTreeNode[],
  acc: BookmarkEntry[] = [],
): BookmarkEntry[] {
  for (const node of nodes) {
    if (node.url) {
      acc.push({
        kind: 'bookmark',
        title: node.title || formatHost(node.url),
        url: node.url,
      });
    }
    if (node.children) {
      flattenBookmarks(node.children, acc);
    }
  }
  return acc;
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

export async function fetchClosedTabs(maxResults = 25): Promise<ClosedTabEntry[]> {
  const sessions = await browser.sessions.getRecentlyClosed({ maxResults });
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
        entries.push({
          kind: 'closed',
          title: `${t(session.window.tabs.length + '個のタブ', quantity(session.window.tabs.length, '件', 'tab'))} (${representative.title || formatHost(representative.url)})`,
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
  return sites.slice(0, limit).map((site) => ({
    kind: 'top',
    title: site.title || formatHost(site.url),
    url: site.url,
  }));
}

export async function fetchBookmarks(): Promise<{
  allBookmarks: BookmarkEntry[];
  bookmarksBar: BookmarkBarItem[];
}> {
  const tree = await browser.bookmarks.getTree();
  return {
    allBookmarks: flattenBookmarks(tree),
    bookmarksBar: extractBookmarksBar(tree),
  };
}

export async function loadDashboardSnapshot(topSitesLimit = 12): Promise<DashboardSnapshot> {
  const [tabsResult, closedResult, topSitesResult, bookmarksResult] = await Promise.allSettled([
    fetchOpenTabs(),
    fetchClosedTabs(),
    fetchTopSites(topSitesLimit),
    fetchBookmarks(),
  ]);

  return {
    openTabs: tabsResult.status === 'fulfilled' ? tabsResult.value : [],
    closedTabs: closedResult.status === 'fulfilled' ? closedResult.value : [],
    topSites: topSitesResult.status === 'fulfilled' ? topSitesResult.value : [],
    allBookmarks: bookmarksResult.status === 'fulfilled' ? bookmarksResult.value.allBookmarks : [],
    bookmarksBar: bookmarksResult.status === 'fulfilled' ? bookmarksResult.value.bookmarksBar : [],
  };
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
      if (!item.url) continue;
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

async function activateOpenTab(tabId: number, windowId?: number): Promise<void> {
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
      await browser.tabs.update(entry.tabId, { active: true });
      if (entry.windowId !== undefined) {
        await browser.windows.update(entry.windowId, { focused: true });
      }
      return { ok: true };
    }

    if (entry.kind === 'closed') {
      await browser.sessions.restore(entry.sessionId);
      return { ok: true };
    }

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

const categoryPrefix = 'saved-category:';
const listKey = 'saved-show-all';
const contentsKey = 'saved-contents';

const fallbackPrefix = 'clean-new-tab:';
const fallbackChanged = 'clean-new-tab:saved-changed';

function isSavedKey(key: string) {
  return key.startsWith(categoryPrefix) || key === listKey || key === contentsKey;
}

async function writeSavedValue(key: string, value: SavedCategory | boolean | ContentsMode | null) {
  const local = browser.storage?.local;
  const fallbackKey = fallbackPrefix + key;
  // A fallback entry remains authoritative if the extension later gains storage permission.
  if (!local || window.localStorage.getItem(fallbackKey) !== null) {
    if (value === null) window.localStorage.removeItem(fallbackKey);
    else window.localStorage.setItem(fallbackKey, JSON.stringify(value));
    // Native storage events only reach other documents.
    window.dispatchEvent(new Event(fallbackChanged));
  } else if (value === null) {
    await local.remove(key);
  } else {
    await local.set({ [key]: value });
  }
}

export async function saveCategory(name: string, tabs: readonly BookmarkBarItem[]) {
  if (!name.trim() || !tabs.length)
    throw new Error('A folder name and at least one tab are required');
  const category: SavedCategory = {
    id: crypto.randomUUID(),
    name: name.trim(),
    created: Date.now(),
    tabs: tabs.map(({ title, url }) => ({ title, url })),
  };
  await writeSavedValue(categoryPrefix + category.id, category);
}

export async function renameCategory(id: string, name: string) {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Enter a folder name');
  await updateCategory(id, (category) => ({ ...category, name: trimmed }));
}

function makeSavedPage(rawUrl: string, title: string, previousUrl?: string) {
  const input = rawUrl.trim();
  if (input !== previousUrl && !isHttpUrl(input)) throw new Error('Enter an HTTP or HTTPS URL');
  const url = input === previousUrl ? input : new URL(input).href;
  return { url, title: title.trim() || formatHost(url) };
}

export async function addCategoryPage(id: string, rawUrl: string, title: string) {
  const page = makeSavedPage(rawUrl, title);
  await updateCategory(id, (category) => ({ ...category, tabs: [...category.tabs, page] }));
}

export async function changeCategoryPage(
  folder: SavedCategory,
  index: number,
  replacement: BookmarkBarItem | null,
) {
  await updateCategory(folder.id, (current) => {
    // Legacy entries have no IDs and duplicate pages are valid. Verify the list before using its index.
    if (
      !current.tabs[index] ||
      current.tabs.length !== folder.tabs.length ||
      current.tabs.some(
        (page, i) => page.title !== folder.tabs[i].title || page.url !== folder.tabs[i].url,
      )
    ) {
      throw new Error('The page list has changed');
    }
    const tabs = [...current.tabs];
    if (replacement)
      tabs[index] = makeSavedPage(replacement.url, replacement.title, tabs[index].url);
    else tabs.splice(index, 1);
    return { ...current, tabs };
  });
}

async function updateCategory(id: string, update: (category: SavedCategory) => SavedCategory) {
  const key = categoryPrefix + id;
  await navigator.locks.request(key, async () => {
    const { categories } = await loadSavedCategories();
    const category = categories.find((item) => item.id === id);
    if (!category) throw new Error('Folder not found');
    await writeSavedValue(key, update(category));
  });
}

export function removeCategory(id: string) {
  const key = categoryPrefix + id;
  return navigator.locks.request(key, () => writeSavedValue(key, null));
}

export function saveListMode(all: boolean) {
  return writeSavedValue(listKey, all);
}

export function saveContentsMode(mode: ContentsMode) {
  return writeSavedValue(contentsKey, mode);
}

export async function loadSavedCategories() {
  const data: Record<string, unknown> = (await browser.storage?.local?.get(null)) ?? {};
  const fallback = window.localStorage;
  for (let i = 0; i < fallback.length; i++) {
    const key = fallback.key(i);
    if (!key?.startsWith(fallbackPrefix)) continue;
    const savedKey = key.slice(fallbackPrefix.length);
    if (!isSavedKey(savedKey)) continue;
    const raw = fallback.getItem(key);
    if (raw !== null) data[savedKey] = JSON.parse(raw);
  }
  const categories = Object.entries(data)
    .filter(([key]) => key.startsWith(categoryPrefix))
    .map(([, value]) => value)
    .filter(
      (value): value is SavedCategory =>
        typeof value === 'object' &&
        value !== null &&
        'id' in value &&
        typeof value.id === 'string' &&
        'created' in value &&
        typeof value.created === 'number' &&
        'name' in value &&
        typeof value.name === 'string' &&
        'tabs' in value &&
        Array.isArray(value.tabs) &&
        value.tabs.every(
          (tab: unknown) =>
            typeof tab === 'object' &&
            tab !== null &&
            'title' in tab &&
            typeof tab.title === 'string' &&
            'url' in tab &&
            typeof tab.url === 'string',
        ),
    )
    .toSorted((a, b) => b.created - a.created || a.id.localeCompare(b.id));
  const value = data[contentsKey];
  const contents: ContentsMode = value === 'always' || value === 'single' ? value : 'individual';
  return { categories, all: data[listKey] === true, contents };
}

export function onSavedCategoriesChanged(refresh: () => void) {
  browser.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'local' && Object.keys(changes).some(isSavedKey)) refresh();
  });
  window.addEventListener(fallbackChanged, refresh);
  window.addEventListener('storage', (event) => {
    if (
      event.storageArea === window.localStorage &&
      (event.key === null || event.key.startsWith(fallbackPrefix))
    )
      refresh();
  });
}
