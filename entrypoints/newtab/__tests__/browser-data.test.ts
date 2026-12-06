import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  extractBookmarksBar,
  fetchClosedTabs,
  fetchTopSites,
  flattenBookmarks,
  formatHost,
  isHttpUrl,
  isNewTabUrl,
  searchHistory,
} from '../services/browser-data';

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

  it('formats URL hosts cleanly', () => {
    expect(formatHost('https://example.com/')).toBe('example.com');
    expect(formatHost('https://example.com/docs/intro')).toBe('example.com/docs/intro');
    expect(formatHost('not-a-url')).toBe('not-a-url');
  });

  it('requests enough recent sessions for the largest dashboard limit', async () => {
    const getSessions = vi.spyOn(fakeBrowser.sessions, 'getRecentlyClosed').mockResolvedValue([]);
    await fetchClosedTabs();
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
      expect(await fetchTopSites(25)).toHaveLength(25);
      expect(get).toHaveBeenLastCalledWith({ limit: 25 });
      vi.stubEnv('BROWSER', 'chrome');
      expect(await fetchTopSites()).toHaveLength(12);
      expect(get).toHaveBeenLastCalledWith();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('validates http and https schemes only', () => {
    expect(isHttpUrl('https://example.com')).toBe(true);
    expect(isHttpUrl('http://localhost:3000')).toBe(true);
    expect(isHttpUrl('chrome://settings')).toBe(false);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('not-a-url')).toBe(false);
  });

  it('detects browser and extension new tab URLs', () => {
    expect(isNewTabUrl('chrome://newtab/')).toBe(true);
    expect(isNewTabUrl('edge://newtab')).toBe(true);
    expect(isNewTabUrl('brave://newtab')).toBe(true);
    expect(isNewTabUrl('about:newtab')).toBe(true);
    expect(isNewTabUrl(fakeBrowser.runtime.getURL('/newtab.html'))).toBe(true);
    expect(isNewTabUrl('https://example.com')).toBe(false);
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
      { title: 'MDN', url: 'https://developer.mozilla.org/' },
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

    const closed = await fetchClosedTabs(12);
    expect(closed).toEqual([
      {
        kind: 'closed',
        title: '2個のタブ (WXT)',
        url: 'https://wxt.dev/',
        sessionId: 'w-1',
        favIconUrl: undefined,
      },
    ]);
  });
});
