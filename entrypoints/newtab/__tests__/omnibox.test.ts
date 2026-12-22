import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Browser } from 'wxt/browser';
import type { UnifiedEntry } from '@/shared/entries';
import {
  escapeOmniboxXml,
  formatOmniboxSuggestion,
  getOmniboxDefaultSuggestion,
  openOmniboxTarget,
  searchOmniboxEntries,
} from '../../background/omnibox';
import { fakeBrowser, tabDefaults } from './fake-browser';

function makeBookmarkNode(
  node: Omit<Browser.bookmarks.BookmarkTreeNode, 'syncing' | 'children'> & {
    children?: Browser.bookmarks.BookmarkTreeNode[];
  },
): Browser.bookmarks.BookmarkTreeNode {
  return { syncing: false, ...node };
}

const mockTab = {
  id: 1,
  index: 0,
  windowId: 1,
  highlighted: false,
  active: true,
  pinned: false,
  incognito: false,
  frozen: false,
  autoDiscardable: true,
  discarded: false,
  groupId: -1,
  selected: false,
  lastAccessed: 0,
};

const mockWindow = {
  id: 1,
  focused: true,
  incognito: false,
  alwaysOnTop: false,
};

const mockSession = {
  lastModified: 1,
  tab: mockTab,
};

describe('omnibox', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('escapes XML special characters for Chrome omnibox descriptions', () => {
    expect(escapeOmniboxXml(`A & B <tag> "quoted" 'single'`)).toBe(
      'A &amp; B &lt;tag&gt; &quot;quoted&quot; &#39;single&#39;',
    );
  });

  it('formats suggestions with escaped XML for Chrome and plain text for Firefox', () => {
    const entry: UnifiedEntry = {
      kind: 'tab',
      tabId: 1,
      title: 'R&D <Alpha> "Docs"',
      url: 'https://example.com/search?a=1&b=2',
    };

    const chromeResult = formatOmniboxSuggestion(entry, {
      supportsXmlMarkup: true,
      language: 'ja',
    });
    expect(chromeResult.content).toBe(entry.url);
    expect(chromeResult.description).toBe(
      '<dim>[タブ]</dim> R&amp;D &lt;Alpha&gt; &quot;Docs&quot; <dim>—</dim> <url>example.com/search</url>',
    );

    const firefoxResult = formatOmniboxSuggestion(entry, {
      supportsXmlMarkup: false,
      language: 'en',
    });
    expect(firefoxResult.content).toBe(entry.url);
    expect(firefoxResult.description).toBe('[Tab] R&D <Alpha> "Docs" — example.com/search');

    expect(
      getOmniboxDefaultSuggestion({ supportsXmlMarkup: true, language: 'ja' }).description,
    ).toContain('<match>%s</match>');
    expect(
      getOmniboxDefaultSuggestion({ supportsXmlMarkup: false, language: 'en' }).description,
    ).not.toContain('<match>');
  });

  it.each([
    ['ja-JP', 'タブ', 'タブ・ブックマーク'],
    ['en-US', 'Tab', 'Search tabs'],
    ['fr-FR', 'Tab', 'Search tabs'],
    ['de-DE', 'Tab', 'Search tabs'],
    ['', 'Tab', 'Search tabs'],
    [null, 'Tab', 'Search tabs'],
  ] as const)(
    'localizes the default and result labels for UI locale %s',
    (locale, label, prompt) => {
      vi.spyOn(fakeBrowser.i18n, 'getUILanguage').mockImplementation(() => {
        if (locale === null) throw new Error('Unavailable');
        return locale;
      });
      const entry = { kind: 'tab', tabId: 42, title: 'Docs', url: 'https://example.com/' } as const;
      expect(getOmniboxDefaultSuggestion().description).toContain(prompt);
      expect(formatOmniboxSuggestion(entry).description).toContain(`[${label}]`);
    },
  );

  it.each([
    ['en-US', 1, '1 tab (Docs)'],
    ['en-US', 2, '2 tabs (Docs)'],
    ['ja-JP', 2, '2個のタブ (Docs)'],
  ] as const)(
    'uses the browser locale %s for a closed window of %i tabs',
    async (locale, count, title) => {
      vi.spyOn(fakeBrowser.i18n, 'getUILanguage').mockReturnValue(locale);
      const tabs = Array.from({ length: count }, (_, id) => ({
        ...mockTab,
        id,
        title: 'Docs',
        url: 'https://example.org/' + id,
      }));
      vi.spyOn(fakeBrowser.sessions, 'getRecentlyClosed').mockResolvedValue([
        { lastModified: 1, window: { ...mockWindow, sessionId: 'window-1', tabs } },
      ]);
      const results = await searchOmniboxEntries('Docs');
      expect(results[0]).toMatchObject({ kind: 'closed', sessionId: 'window-1', title });
    },
  );

  it('searches across tabs, closed tabs, bookmarks, and history with priority, deduplication, and limit', async () => {
    vi.spyOn(fakeBrowser.tabs, 'query').mockResolvedValue([
      {
        ...tabDefaults,
        id: 10,
        windowId: 2,
        title: 'Example Open Tab',
        url: 'https://example.com/',
        active: false,
        highlighted: false,
        incognito: false,
        index: 0,
        pinned: false,
      },
    ]);
    vi.spyOn(fakeBrowser.sessions, 'getRecentlyClosed').mockResolvedValue([
      {
        lastModified: 2,
        tab: {
          ...tabDefaults,
          active: false,
          highlighted: false,
          incognito: false,
          index: 0,
          pinned: false,
          windowId: 1,
          title: 'Example Closed Dup',
          url: 'https://example.com',
          sessionId: 's-dup',
        },
      },
      {
        lastModified: 1,
        tab: {
          ...tabDefaults,
          active: false,
          highlighted: false,
          incognito: false,
          index: 0,
          pinned: false,
          windowId: 1,
          title: 'Example Closed Unique',
          url: 'https://example.com/closed',
          sessionId: 's-unique',
        },
      },
    ]);
    vi.spyOn(fakeBrowser.bookmarks, 'getTree').mockResolvedValue([
      makeBookmarkNode({
        id: '0',
        title: '',
        children: [
          makeBookmarkNode({
            id: '1',
            title: 'Bar',
            children: [
              makeBookmarkNode({ id: '10', title: 'Example BM Dup', url: 'https://example.com/' }),
              makeBookmarkNode({
                id: '11',
                title: 'Example BM Unique',
                url: 'https://example.com/bm',
              }),
            ],
          }),
        ],
      }),
    ]);
    vi.spyOn(fakeBrowser.history, 'search').mockResolvedValue([
      { id: 'h1', title: 'Example Hist Dup', url: 'https://example.com/bm' },
      { id: 'h2', title: 'Example Hist 1', url: 'https://example.com/hist-1' },
      { id: 'h3', title: 'Example Hist 2', url: 'https://example.com/hist-2' },
    ]);

    const results = await searchOmniboxEntries('example', 4);
    expect(results.map((r) => `${r.kind}:${r.title}`)).toEqual([
      'tab:Example Open Tab',
      'closed:Example Closed Unique',
      'bookmark:Example BM Unique',
      'history:Example Hist 1',
    ]);
  });

  it('skips unsupported bookmark and history links before applying the suggestion limit', async () => {
    vi.spyOn(fakeBrowser.tabs, 'query').mockResolvedValue([]);
    vi.spyOn(fakeBrowser.sessions, 'getRecentlyClosed').mockResolvedValue([]);
    vi.spyOn(fakeBrowser.bookmarks, 'getTree').mockResolvedValue([
      makeBookmarkNode({ id: '1', title: 'Guide', url: 'data:text/plain,guide' }),
    ]);
    vi.spyOn(fakeBrowser.history, 'search').mockResolvedValue([
      { id: '2', title: 'Guide', url: 'unsupported:guide' },
      { id: '3', title: 'Guide', url: 'https://example.com/guide' },
    ]);
    const update = vi.spyOn(fakeBrowser.tabs, 'update').mockResolvedValue(mockTab);

    expect(await openOmniboxTarget('guide', 'currentTab')).toBe(true);
    expect(update).toHaveBeenCalledWith({ url: 'https://example.com/guide' });
  });

  it('switches to an existing open tab and focuses its window when selected', async () => {
    const updateTab = vi.spyOn(fakeBrowser.tabs, 'update').mockResolvedValue(mockTab);
    const updateWindow = vi.spyOn(fakeBrowser.windows, 'update').mockResolvedValue(mockWindow);

    const cached: UnifiedEntry[] = [
      { kind: 'tab', tabId: 42, windowId: 7, title: 'GitHub', url: 'https://github.com/' },
    ];

    const ok = await openOmniboxTarget('https://github.com/', 'currentTab', cached);
    expect(ok).toBe(true);
    expect(updateTab).toHaveBeenCalledWith(42, { active: true });
    expect(updateWindow).toHaveBeenCalledWith(7, { focused: true });
  });

  describe.each(['cached', 'direct'])('%s URL matching an open tab', (source) => {
    const url = 'https://example.com/docs';
    const entry = { kind: 'tab', tabId: 42, windowId: 7, title: 'Docs', url } as const;
    const cached = source === 'cached' ? [entry] : [];

    beforeEach(() => {
      vi.spyOn(fakeBrowser.tabs, 'query').mockResolvedValue(
        source === 'direct' ? [{ ...mockTab, id: 42, windowId: 7, url }] : [],
      );
    });

    const dispositions = ['currentTab', 'newForegroundTab', 'newBackgroundTab'] as const;
    it.each(dispositions)('does not navigate again if focus fails (%s)', async (disposition) => {
      const update = vi.spyOn(fakeBrowser.tabs, 'update').mockResolvedValue(mockTab);
      const create = vi.spyOn(fakeBrowser.tabs, 'create').mockResolvedValue(mockTab);
      const focus = vi
        .spyOn(fakeBrowser.windows, 'update')
        .mockRejectedValue(new Error('Window unavailable'));

      expect(await openOmniboxTarget(url, disposition, cached)).toBe(true);
      expect(update.mock.calls).toEqual([[42, { active: true }]]);
      expect(focus).toHaveBeenCalledWith(7, { focused: true });
      expect(create).not.toHaveBeenCalled();
    });

    it.each([
      ['currentTab', [[{ url }]], []],
      ['newForegroundTab', [], [[{ url, active: true }]]],
      ['newBackgroundTab', [], [[{ url, active: false }]]],
    ] as const)(
      'falls back to the URL if the tab disappears (%s)',
      async (disposition, navigation, creation) => {
        const update = vi
          .spyOn(fakeBrowser.tabs, 'update')
          .mockRejectedValueOnce(new Error('Tab closed'))
          .mockResolvedValue(mockTab);
        const create = vi.spyOn(fakeBrowser.tabs, 'create').mockResolvedValue(mockTab);
        const focus = vi.spyOn(fakeBrowser.windows, 'update').mockResolvedValue(mockWindow);

        expect(await openOmniboxTarget(url, disposition, cached)).toBe(true);
        expect(focus).not.toHaveBeenCalled();
        expect(update.mock.calls).toEqual([[42, { active: true }], ...navigation]);
        expect(create.mock.calls).toEqual(creation);
      },
    );
  });

  it('applies the navigation policy to cached links and background session URLs', async () => {
    const update = vi.spyOn(fakeBrowser.tabs, 'update');
    const create = vi.spyOn(fakeBrowser.tabs, 'create');
    const url = 'data:text/plain,example';
    expect(
      await openOmniboxTarget(url, 'currentTab', [{ kind: 'bookmark', title: 'Example', url }]),
    ).toBe(false);
    expect(
      await openOmniboxTarget(url, 'newBackgroundTab', [
        { kind: 'closed', sessionId: 'session', title: 'Example', url },
      ]),
    ).toBe(false);
    expect(update).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('opens URLs according to omnibox disposition (currentTab, newForegroundTab, newBackgroundTab)', async () => {
    const updateTab = vi.spyOn(fakeBrowser.tabs, 'update').mockResolvedValue(mockTab);
    const createTab = vi.spyOn(fakeBrowser.tabs, 'create').mockResolvedValue(mockTab);
    vi.spyOn(fakeBrowser.tabs, 'query').mockResolvedValue([]);

    await openOmniboxTarget('https://wxt.dev/', 'currentTab');
    expect(updateTab).toHaveBeenLastCalledWith({ url: 'https://wxt.dev/' });

    await openOmniboxTarget('https://wxt.dev/guide', 'newForegroundTab');
    expect(createTab).toHaveBeenLastCalledWith({ url: 'https://wxt.dev/guide', active: true });

    await openOmniboxTarget('https://wxt.dev/api', 'newBackgroundTab');
    expect(createTab).toHaveBeenLastCalledWith({ url: 'https://wxt.dev/api', active: false });
  });

  it('restores closed tabs on current/foreground disposition and opens background tab on newBackgroundTab', async () => {
    const restore = vi.spyOn(fakeBrowser.sessions, 'restore').mockResolvedValue(mockSession);
    const createTab = vi.spyOn(fakeBrowser.tabs, 'create').mockResolvedValue(mockTab);

    const cached: UnifiedEntry[] = [
      { kind: 'closed', sessionId: 'sess-99', title: 'Docs', url: 'https://docs.example.com/' },
    ];

    await openOmniboxTarget('https://docs.example.com/', 'currentTab', cached);
    expect(restore).toHaveBeenCalledWith('sess-99');

    await openOmniboxTarget('https://docs.example.com/', 'newBackgroundTab', cached);
    expect(createTab).toHaveBeenCalledWith({ url: 'https://docs.example.com/', active: false });
  });

  it('switches to an existing open file:// tab or navigates directly when none is open', async () => {
    const updateTab = vi.spyOn(fakeBrowser.tabs, 'update').mockResolvedValue(mockTab);
    const updateWindow = vi.spyOn(fakeBrowser.windows, 'update').mockResolvedValue(mockWindow);
    const createTab = vi.spyOn(fakeBrowser.tabs, 'create').mockResolvedValue(mockTab);
    const queryTabs = vi.spyOn(fakeBrowser.tabs, 'query').mockResolvedValue([
      {
        ...mockTab,
        id: 55,
        windowId: 3,
        title: 'Local Index',
        url: 'file:///C:/docs/index.html',
      },
    ]);

    expect(await openOmniboxTarget('file:///C:/docs/index.html', 'currentTab')).toBe(true);
    expect(updateTab).toHaveBeenCalledWith(55, { active: true });
    expect(updateWindow).toHaveBeenCalledWith(3, { focused: true });

    queryTabs.mockResolvedValue([]);
    expect(await openOmniboxTarget('file:///C:/docs/other.html', 'currentTab')).toBe(true);
    expect(updateTab).toHaveBeenLastCalledWith({ url: 'file:///C:/docs/other.html' });

    expect(await openOmniboxTarget('file:///C:/docs/other.html', 'newForegroundTab')).toBe(true);
    expect(createTab).toHaveBeenLastCalledWith({
      url: 'file:///C:/docs/other.html',
      active: true,
    });
  });
});
