import { describe, expect, it } from 'vitest';
import {
  findEntryIndex,
  getEntryIdentity,
  type BookmarkEntry,
  type ClosedTabEntry,
  type HistoryEntry,
  type OpenTabEntry,
} from '@/shared/entries';
import { buildUnifiedSearchResults, matchesQuery, tokenizeQuery } from '@/shared/search';
import { normalizeDedupUrl } from '@/shared/urls';

describe('search', () => {
  it('tokenizes whitespace-separated queries in lowercase', () => {
    expect(tokenizeQuery('  GitHub   Issues  ')).toEqual(['github', 'issues']);
    expect(tokenizeQuery('   ')).toEqual([]);
  });

  it('matches multi-word queries across both title and URL', () => {
    const entry: OpenTabEntry = {
      kind: 'tab',
      title: 'Issues · wxt-dev/wxt',
      url: 'https://github.com/wxt-dev/wxt/issues',
      tabId: 1,
    };

    expect(matchesQuery(entry, ['github', 'issues'])).toBe(true);
    expect(matchesQuery(entry, ['wxt', 'github'])).toBe(true);
    expect(matchesQuery(entry, ['github', 'pull'])).toBe(false);
  });

  it('normalizes root trailing slashes for deduplication', () => {
    expect(normalizeDedupUrl('https://example.com')).toBe('https://example.com/');
    expect(normalizeDedupUrl('https://example.com/')).toBe('https://example.com/');
    expect(normalizeDedupUrl('https://example.com/docs')).toBe('https://example.com/docs');
  });

  it('deduplicates by normalized URL with priority tabs -> closed -> bookmarks -> history', () => {
    const openTabs: OpenTabEntry[] = [
      { kind: 'tab', title: 'Example Open', url: 'https://example.com/', tabId: 10 },
    ];
    const closedTabs: ClosedTabEntry[] = [
      { kind: 'closed', title: 'Example Closed', url: 'https://example.com', sessionId: 's1' },
      { kind: 'closed', title: 'Docs Closed', url: 'https://example.com/docs', sessionId: 's2' },
    ];
    const allBookmarks: BookmarkEntry[] = [
      { kind: 'bookmark', title: 'Example BM', url: 'https://example.com' },
      { kind: 'bookmark', title: 'Docs BM', url: 'https://example.com/docs' },
      { kind: 'bookmark', title: 'Blog BM', url: 'https://example.com/blog' },
    ];
    const historyEntries: HistoryEntry[] = [
      { kind: 'history', title: 'Example Hist', url: 'https://example.com/' },
      { kind: 'history', title: 'Blog Hist', url: 'https://example.com/blog' },
      { kind: 'history', title: 'News Hist', url: 'https://example.com/news' },
    ];

    const results = buildUnifiedSearchResults({
      query: 'example',
      openTabs,
      closedTabs,
      allBookmarks,
      historyEntries,
    });

    expect(results.map((r) => `${r.kind}:${r.title}`)).toEqual([
      'tab:Example Open',
      'closed:Docs Closed',
      'bookmark:Blog BM',
      'history:News Hist',
    ]);
  });

  it('respects the result limit and returns empty for blank queries', () => {
    const allBookmarks: BookmarkEntry[] = Array.from({ length: 10 }, (_, idx) => ({
      kind: 'bookmark',
      title: `Item ${idx}`,
      url: `https://example.com/${idx}`,
    }));

    expect(
      buildUnifiedSearchResults({
        query: '   ',
        openTabs: [],
        closedTabs: [],
        allBookmarks,
        historyEntries: [],
      }),
    ).toEqual([]);

    expect(
      buildUnifiedSearchResults({
        query: 'item',
        openTabs: [],
        closedTabs: [],
        allBookmarks,
        historyEntries: [],
        limit: 3,
      }),
    ).toHaveLength(3);
  });

  it('stops reading lower-priority sources once enough unique matches are found', () => {
    const first = { kind: 'tab', title: 'Docs', url: 'https://example.com', tabId: 1 } as const;
    const sources = {
      query: 'docs',
      openTabs: [first],
      closedTabs: [],
      allBookmarks: [
        {
          kind: 'bookmark' as const,
          url: 'https://example.org',
          get title(): string {
            throw new Error('Unexpected bookmark scan');
          },
        },
      ],
      historyEntries: [],
    };
    expect(buildUnifiedSearchResults({ ...sources, limit: 1 })).toEqual([first]);
    expect(buildUnifiedSearchResults({ ...sources, limit: 0 })).toEqual([]);
  });

  it('preserves history matches supplied by the browser even when the title has changed', () => {
    const entry = { kind: 'history', title: 'New title', url: 'https://example.org' } as const;
    expect(
      buildUnifiedSearchResults({
        query: 'previous',
        openTabs: [],
        closedTabs: [],
        allBookmarks: [],
        historyEntries: [entry],
      }),
    ).toEqual([entry]);
  });

  it('builds stable identities for preserving selection across refreshes', () => {
    expect(getEntryIdentity({ kind: 'tab', title: 'A', url: 'https://a.test', tabId: 42 })).toBe(
      'tab:42',
    );
    expect(
      getEntryIdentity({ kind: 'closed', title: 'B', url: 'https://b.test', sessionId: 'sess-1' }),
    ).toBe('closed:sess-1');
    expect(getEntryIdentity({ kind: 'bookmark', title: 'C', url: 'https://c.test' })).toBe(
      'bookmark:https://c.test/',
    );
  });

  it('follows the selected session when two closed tabs have the same URL', () => {
    const first: ClosedTabEntry = {
      kind: 'closed',
      sessionId: 'a',
      title: 'Same',
      url: 'https://example.com/',
    };
    const second = { ...first, sessionId: 'b' };
    expect(findEntryIndex([second, first], getEntryIdentity(first), 0)).toBe(1);
  });

  it('falls back to the same position, then the last row, then no row', () => {
    const rows: OpenTabEntry[] = [1, 2].map((tabId) => ({
      kind: 'tab',
      tabId,
      title: String(tabId),
      url: 'https://example.com/' + tabId,
    }));
    expect(findEntryIndex(rows, 'tab:3', 0)).toBe(0);
    expect(findEntryIndex(rows, 'tab:3', 2)).toBe(1);
    expect(findEntryIndex([], 'tab:3', 0)).toBe(-1);
  });
});
