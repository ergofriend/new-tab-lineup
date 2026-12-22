import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Browser } from 'wxt/browser';
import {
  extractBookmarksBar,
  flattenBookmarks,
  resolveFolderPath,
} from '@/shared/browser/bookmarks';
import { fetchTopSites, searchHistory } from '@/shared/browser/history';
import { openEntry } from '@/shared/browser/navigation';
import { getDisplayLanguage, isNewTabUrl } from '@/shared/browser/runtime';
import { fetchClosedTabs, onTabActivity } from '@/shared/browser/tabs';
import { formatHost, isFileUrl, isHttpUrl, isNavigableUrl } from '@/shared/urls';
import { displayLanguage, setLanguage } from '../ui/language';
import { fakeBrowser, tabDefaults } from './fake-browser';

function makeBookmarkNode(
  node: Omit<Browser.bookmarks.BookmarkTreeNode, 'syncing' | 'children'> & {
    children?: Browser.bookmarks.BookmarkTreeNode[];
  },
): Browser.bookmarks.BookmarkTreeNode {
  return { syncing: false, ...node };
}

describe('browser-data', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const mockTab = {
    ...tabDefaults,
    id: 1,
    index: 0,
    windowId: 1,
    highlighted: false,
    active: true,
    pinned: false,
    incognito: false,
  };

  it.each([
    ['ja', 'ja'],
    ['ja-JP', 'ja'],
    ['JA_jp', 'ja'],
    ['en-US', 'en'],
    ['fr-FR', 'en'],
    ['jam', 'en'],
    ['', 'en'],
  ])('uses the browser UI locale %s only without a valid preference', (locale, expected) => {
    const read = vi.spyOn(fakeBrowser.i18n, 'getUILanguage').mockReturnValue(locale);
    expect(getDisplayLanguage('ja')).toBe('ja');
    expect(getDisplayLanguage('en')).toBe('en');
    expect(read).not.toHaveBeenCalled();
    expect(getDisplayLanguage(null)).toBe(expected);
    expect(getDisplayLanguage('invalid')).toBe(expected);
  });

  it('uses English if the UI locale cannot be read', () => {
    vi.spyOn(fakeBrowser.i18n, 'getUILanguage').mockImplementation(() => {
      throw new Error('Unavailable');
    });
    expect(getDisplayLanguage(null)).toBe('en');
  });

  it('formats URL hosts cleanly', () => {
    expect(formatHost('https://example.com/')).toBe('example.com');
    expect(formatHost('https://example.com/docs/intro')).toBe('example.com/docs/intro');
    const encoded = 'ja.wikipedia.org/wiki/%E4%BA%AC%E9%83%BD%E5%B8%82';
    expect(formatHost('https://' + encoded)).toBe(encoded);
    expect(formatHost('https://' + encoded, { decodePath: true })).toBe(
      'ja.wikipedia.org/wiki/京都市',
    );
    expect(formatHost('https://example.com/%E0%A4%A', { decodePath: true })).toBe(
      'example.com/%E0%A4%A',
    );
    expect(formatHost('file:///C:/Users/alice/doc.html')).toBe('file:///C:/Users/alice/doc.html');
    expect(formatHost('file:///Users/alice/notes.pdf')).toBe('file:///Users/alice/notes.pdf');
    expect(formatHost('file://server/share/readme.txt')).toBe('file://server/share/readme.txt');
    expect(formatHost('not-a-url')).toBe('not-a-url');
  });

  it('requests enough recent sessions for the largest dashboard limit', async () => {
    const getSessions = vi.spyOn(fakeBrowser.sessions, 'getRecentlyClosed').mockResolvedValue([]);
    await fetchClosedTabs(() => displayLanguage.value);
    expect(getSessions).toHaveBeenCalledWith({ maxResults: 25 });
  });

  it('requests the selected limit only on Firefox', async () => {
    const sites = Array.from({ length: 35 }, (_, i) => ({
      url: 'https://example.com/' + i,
      title: String(i),
    }));
    const get = vi.spyOn(fakeBrowser.topSites, 'get').mockResolvedValue(sites);
    try {
      vi.stubEnv('BROWSER', 'firefox');
      expect(await fetchTopSites()).toHaveLength(12);
      expect(get).toHaveBeenLastCalledWith({ limit: 12 });
      expect(await fetchTopSites(25)).toHaveLength(25);
      expect(get).toHaveBeenLastCalledWith({ limit: 25 });
      vi.stubEnv('BROWSER', 'chrome');
      expect(await fetchTopSites()).toHaveLength(12);
      expect(get).toHaveBeenLastCalledWith();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('keeps unsupported destinations out of the top sites list', async () => {
    vi.spyOn(fakeBrowser.topSites, 'get').mockResolvedValue([
      { title: 'Unavailable', url: 'data:text/plain,example' },
      { title: 'Example', url: 'https://example.com/' },
    ]);
    expect(await fetchTopSites(1)).toEqual([
      { kind: 'top', title: 'Example', url: 'https://example.com/' },
    ]);
  });

  it('validates http and https schemes only', () => {
    expect(isHttpUrl('https://example.com')).toBe(true);
    expect(isHttpUrl('http://localhost:3000')).toBe(true);
    expect(isHttpUrl('file:///C:/Users/alice/doc.html')).toBe(false);
    expect(isHttpUrl('chrome://settings')).toBe(false);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('not-a-url')).toBe(false);
  });

  it.each([
    'https://example.org',
    'http://localhost',
    'file:///notes',
    'about:bookmarks',
    'brave://settings',
    'chrome://bookmarks/',
    'edge://favorites/',
  ])('supports browser destinations %s', (url) => {
    expect(isNavigableUrl(url)).toBe(true);
  });

  it.each(['javascript:void(0)', 'data:text/plain,example', 'relative/path', 'about blank'])(
    'keeps unsupported URLs out of tab navigation: %s',
    async (url) => {
      const update = vi.spyOn(fakeBrowser.tabs, 'update');
      const create = vi.spyOn(fakeBrowser.tabs, 'create');
      const bookmark = { kind: 'bookmark', title: 'Example', url } as const;
      expect(await openEntry(bookmark)).toEqual({ ok: false, reason: 'failed' });
      expect(await openEntry(bookmark, { openInNewTab: true })).toEqual({
        ok: false,
        reason: 'failed',
      });
      expect(update).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    },
  );

  it('detects file URLs accurately', () => {
    expect(isFileUrl('file:///C:/Users/alice/doc.html')).toBe(true);
    expect(isFileUrl('file:///Users/alice/notes.pdf')).toBe(true);
    expect(isFileUrl('file://server/share/readme.txt')).toBe(true);
    expect(isFileUrl('https://example.com')).toBe(false);
    expect(isFileUrl('chrome://settings')).toBe(false);
    expect(isFileUrl('not-a-url')).toBe(false);
  });

  it('detects browser and extension new tab URLs', () => {
    expect(isNewTabUrl('chrome://newtab/')).toBe(true);
    expect(isNewTabUrl('edge://newtab')).toBe(true);
    expect(isNewTabUrl('brave://newtab')).toBe(true);
    expect(isNewTabUrl('about:newtab')).toBe(true);
    expect(isNewTabUrl(fakeBrowser.runtime.getURL('/newtab.html'))).toBe(true);
    expect(isNewTabUrl('https://example.com')).toBe(false);
  });

  it('ignores this page finishing its own load and treats a title change as a tabs-only update', () => {
    const url = fakeBrowser.runtime.getURL('/newtab.html');
    vi.stubGlobal('location', { href: url });
    const updated = vi.spyOn(fakeBrowser.tabs.onUpdated, 'addListener');
    const sessions = vi
      .spyOn(fakeBrowser.sessions.onChanged, 'addListener')
      .mockImplementation(() => {});
    const refresh = vi.fn<() => void>();
    const titles = vi.fn<() => void>();
    onTabActivity(refresh, titles);
    const notify = updated.mock.calls[0][0];

    notify(1, { status: 'complete' }, { ...mockTab, url });
    expect(refresh).not.toHaveBeenCalled();
    expect(titles).not.toHaveBeenCalled();

    notify(1, { title: 'Renamed' }, { ...mockTab, url: 'https://example.org/' });
    expect(titles).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();

    notify(1, { url }, { ...mockTab, url });
    expect(refresh).toHaveBeenCalledTimes(1);
    sessions.mock.calls[0][0]();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('stops at the nearest surviving parent if a folder moved or became a link', () => {
    const link = makeBookmarkNode({ id: 'link', title: 'Site', url: 'https://example.org' });
    const nested = { id: 'nested', title: 'Nested', syncing: false, children: [link] };
    const root = { id: 'root', title: 'Root', syncing: false, children: [nested] };
    expect(resolveFolderPath(root, [])).toEqual([root]);
    expect(resolveFolderPath(root, ['nested'])).toEqual([root, nested]);
    expect(resolveFolderPath(root, ['lost', 'nested'])).toEqual([root]);
    expect(resolveFolderPath(root, ['nested', 'link'])).toEqual([root, nested]);
  });

  it('flattens nested bookmarks and falls back to host for untitled entries', () => {
    const tree: Browser.bookmarks.BookmarkTreeNode[] = [
      makeBookmarkNode({
        id: '0',
        title: '',
        children: [
          makeBookmarkNode({
            id: '1',
            title: 'Bookmarks Bar',
            children: [
              makeBookmarkNode({ id: '10', title: 'GitHub', url: 'https://github.com/' }),
              makeBookmarkNode({
                id: '11',
                title: 'Nested',
                children: [makeBookmarkNode({ id: '12', title: '', url: 'https://wxt.dev/guide' })],
              }),
            ],
          }),
        ],
      }),
    ];

    expect(flattenBookmarks(tree)).toEqual([
      { kind: 'bookmark', title: 'GitHub', url: 'https://github.com/' },
      { kind: 'bookmark', title: 'wxt.dev/guide', url: 'https://wxt.dev/guide' },
    ]);
  });

  it('extracts bookmarks bar items across Chrome and Firefox trees and skips folders', () => {
    const firefoxTree: Browser.bookmarks.BookmarkTreeNode[] = [
      makeBookmarkNode({
        id: 'root________',
        title: '',
        children: [
          makeBookmarkNode({ id: 'menu________', title: 'Bookmarks Menu', children: [] }),
          makeBookmarkNode({
            id: 'toolbar_____',
            title: 'Bookmarks Toolbar',
            children: [
              makeBookmarkNode({ id: 'f1', title: 'Folder', children: [] }),
              makeBookmarkNode({ id: 'b1', title: 'MDN', url: 'https://developer.mozilla.org/' }),
            ],
          }),
        ],
      }),
    ];

    expect(extractBookmarksBar(firefoxTree)).toEqual([
      { id: 'b1', title: 'MDN', url: 'https://developer.mozilla.org/' },
    ]);
  });

  it('queries full history with startTime: 0', async () => {
    const spy = vi.spyOn(fakeBrowser.history, 'search').mockResolvedValue([
      { id: '1', title: 'Old Visit', url: 'https://example.com/old' },
      { id: '2', title: 'Missing URL' },
    ]);

    const results = await searchHistory('old', 15);

    expect(spy).toHaveBeenCalledWith({
      text: 'old',
      maxResults: 15,
      startTime: 0,
    });
    expect(results).toEqual([
      { kind: 'history', title: 'Old Visit', url: 'https://example.com/old' },
    ]);
  });

  it('filters new tab URLs in recently closed tabs and selects a valid representative tab for windows', async () => {
    vi.spyOn(fakeBrowser.sessions, 'getRecentlyClosed').mockResolvedValue([
      {
        lastModified: 3,
        tab: {
          ...tabDefaults,
          active: false,
          highlighted: false,
          incognito: false,
          index: 0,
          pinned: false,
          windowId: 1,
          url: 'chrome://newtab/',
          title: 'New Tab',
          sessionId: 's-newtab',
        },
      },
      {
        lastModified: 2,
        window: {
          alwaysOnTop: false,
          focused: false,
          incognito: false,
          sessionId: 'w-1',
          tabs: [
            {
              ...tabDefaults,
              active: false,
              highlighted: false,
              incognito: false,
              index: 0,
              pinned: false,
              windowId: 2,
              url: 'chrome://newtab/',
              title: 'New Tab',
            },
            {
              ...tabDefaults,
              active: true,
              highlighted: true,
              incognito: false,
              index: 1,
              pinned: false,
              windowId: 2,
              url: 'https://wxt.dev/',
              title: 'WXT',
            },
          ],
        },
      },
    ]);

    const closed = await fetchClosedTabs(() => displayLanguage.value);
    expect(closed).toEqual([
      {
        kind: 'closed',
        title: '2個のタブ (WXT)',
        url: 'https://wxt.dev/',
        sessionId: 'w-1',
        favIconUrl: undefined,
      },
    ]);
    try {
      setLanguage('en');
      expect(closed[0].title).toBe('2 tabs (WXT)');
    } finally {
      setLanguage('ja');
    }
    expect(closed[0].title).toBe('2個のタブ (WXT)');
  });

  describe('openEntry', () => {
    const mockWindow = {
      id: 1,
      focused: true,
      incognito: false,
      alwaysOnTop: false,
    };

    it('reports tab activation independently of window focus', async () => {
      const entry = {
        kind: 'tab',
        tabId: 42,
        windowId: 7,
        title: 'Docs',
        url: 'https://example.com/',
      } as const;
      const update = vi.spyOn(fakeBrowser.tabs, 'update').mockResolvedValue(mockTab);
      const focus = vi
        .spyOn(fakeBrowser.windows, 'update')
        .mockRejectedValue(new Error('Window unavailable'));

      expect(await openEntry(entry)).toEqual({ ok: true });
      expect(update.mock.calls).toEqual([[42, { active: true }]]);
      expect(focus).toHaveBeenCalledWith(7, { focused: true });

      update.mockRejectedValueOnce(new Error('Tab closed'));
      expect(await openEntry(entry)).toEqual({ ok: false, reason: 'failed' });
      expect(focus).toHaveBeenCalledTimes(1);
    });

    it('opens file:// URLs directly when the browser allows navigation', async () => {
      vi.spyOn(fakeBrowser.tabs, 'query').mockResolvedValue([]);
      const updateTab = vi.spyOn(fakeBrowser.tabs, 'update').mockResolvedValue(mockTab);
      const createTab = vi.spyOn(fakeBrowser.tabs, 'create').mockResolvedValue(mockTab);

      expect(
        await openEntry({
          kind: 'bookmark',
          title: 'Local Doc',
          url: 'file:///C:/docs/index.html',
        }),
      ).toEqual({ ok: true });
      expect(updateTab).toHaveBeenCalledWith({ url: 'file:///C:/docs/index.html' });

      expect(
        await openEntry(
          {
            kind: 'history',
            title: 'Local PDF',
            url: 'file:///C:/docs/spec.pdf',
          },
          { openInNewTab: true },
        ),
      ).toEqual({ ok: true });
      expect(createTab).toHaveBeenCalledWith({
        url: 'file:///C:/docs/spec.pdf',
        active: false,
      });
    });

    it('returns file-url-blocked when the browser rejects file:// navigation', async () => {
      vi.spyOn(fakeBrowser.tabs, 'query').mockResolvedValue([]);
      vi.spyOn(fakeBrowser.tabs, 'update').mockRejectedValue(
        new Error('Illegal URL: file:///C:/docs/index.html'),
      );
      vi.spyOn(fakeBrowser.tabs, 'create').mockRejectedValue(
        new Error('Cannot navigate to a file URL without local file access.'),
      );

      expect(
        await openEntry({
          kind: 'bookmark',
          title: 'Local Doc',
          url: 'file:///C:/docs/index.html',
        }),
      ).toEqual({ ok: false, reason: 'file-url-blocked' });

      expect(
        await openEntry(
          {
            kind: 'top',
            title: 'Local Doc',
            url: 'file:///C:/docs/index.html',
          },
          { openInNewTab: true },
        ),
      ).toEqual({ ok: false, reason: 'file-url-blocked' });
    });

    it('switches to an already open tab matching a file:// URL before calling tabs.update/create with url', async () => {
      vi.spyOn(fakeBrowser.tabs, 'query').mockResolvedValue([
        {
          ...mockTab,
          id: 77,
          windowId: 5,
          title: 'Local Doc',
          url: 'file:///C:/docs/index.html',
        },
      ]);
      const updateTab = vi.spyOn(fakeBrowser.tabs, 'update').mockResolvedValue(mockTab);
      const updateWindow = vi.spyOn(fakeBrowser.windows, 'update').mockResolvedValue(mockWindow);
      const createTab = vi.spyOn(fakeBrowser.tabs, 'create').mockResolvedValue(mockTab);

      expect(
        await openEntry(
          {
            kind: 'bookmark',
            title: 'Local Doc',
            url: 'file:///C:/docs/index.html',
          },
          { openInNewTab: true },
        ),
      ).toEqual({ ok: true });

      expect(updateTab).toHaveBeenCalledWith(77, { active: true });
      expect(updateWindow).toHaveBeenCalledWith(5, { focused: true });
      expect(createTab).not.toHaveBeenCalled();
    });

    it('still succeeds on file:// open-tab fallback when focusing the window fails', async () => {
      vi.spyOn(fakeBrowser.tabs, 'query').mockResolvedValue([
        {
          ...mockTab,
          id: 88,
          windowId: 9,
          title: 'Notes',
          url: 'file:///Users/alice/notes.html',
        },
      ]);
      const updateTab = vi.spyOn(fakeBrowser.tabs, 'update').mockResolvedValue(mockTab);
      vi.spyOn(fakeBrowser.windows, 'update').mockRejectedValue(new Error('Window unavailable'));

      expect(
        await openEntry({
          kind: 'bookmark',
          title: 'Notes',
          url: 'file:///Users/alice/notes.html',
        }),
      ).toEqual({ ok: true });
      expect(updateTab).toHaveBeenCalledWith(88, { active: true });
    });

    it('opens regular https:// entries and reports failed when creation is rejected', async () => {
      const updateTab = vi.spyOn(fakeBrowser.tabs, 'update').mockResolvedValue(mockTab);
      const createTab = vi.spyOn(fakeBrowser.tabs, 'create').mockRejectedValue(new Error('Failed'));

      expect(
        await openEntry({
          kind: 'bookmark',
          title: 'Example',
          url: 'https://example.com/',
        }),
      ).toEqual({ ok: true });
      expect(updateTab).toHaveBeenCalledWith({ url: 'https://example.com/' });

      expect(
        await openEntry(
          {
            kind: 'bookmark',
            title: 'Example',
            url: 'https://example.com/',
          },
          { openInNewTab: true },
        ),
      ).toEqual({ ok: false, reason: 'failed' });
      expect(createTab).toHaveBeenCalledWith({ url: 'https://example.com/', active: false });
    });

    it('returns failed (not file-url-blocked) when switching to a stale open file:// tab fails', async () => {
      vi.spyOn(fakeBrowser.tabs, 'update').mockRejectedValue(new Error('No tab with id'));

      expect(
        await openEntry({
          kind: 'tab',
          tabId: 999,
          windowId: 1,
          title: 'Stale Local Tab',
          url: 'file:///C:/docs/stale.html',
        }),
      ).toEqual({ ok: false, reason: 'failed' });
    });
  });
});
