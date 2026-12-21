import type {
  BookmarkEntry,
  ClosedTabEntry,
  HistoryEntry,
  OpenTabEntry,
  UnifiedEntry,
} from './types';

export interface SearchSources {
  openTabs: readonly OpenTabEntry[];
  closedTabs: readonly ClosedTabEntry[];
  allBookmarks: readonly BookmarkEntry[];
}

export interface UnifiedSearchParams extends SearchSources {
  query: string;
  historyEntries: readonly HistoryEntry[];
  limit?: number;
}

export function normalizeDedupUrl(rawUrl: string): string {
  try {
    return new URL(rawUrl).href;
  } catch {
    return rawUrl;
  }
}

export function tokenizeQuery(rawQuery: string): string[] {
  const normalized = rawQuery.trim().toLowerCase();
  if (!normalized) return [];
  return normalized.split(/\s+/);
}

export function matchesQuery(entry: UnifiedEntry, tokens: readonly string[]): boolean {
  if (tokens.length === 0) return false;
  const titleLower = entry.title.toLowerCase();
  const urlLower = entry.url.toLowerCase();
  return tokens.every((token) => titleLower.includes(token) || urlLower.includes(token));
}

export function getEntryIdentity(entry: UnifiedEntry): string {
  if (entry.kind === 'tab') return `tab:${entry.tabId}`;
  if (entry.kind === 'closed') return `closed:${entry.sessionId}`;
  return `${entry.kind}:${normalizeDedupUrl(entry.url)}`;
}

// Follow the same item after a reorder, or its nearest neighbor after removal.
export function findEntryIndex(
  entries: readonly UnifiedEntry[],
  identity: string | undefined,
  previousIndex: number,
): number {
  const match = identity ? entries.findIndex((entry) => getEntryIdentity(entry) === identity) : -1;
  return match >= 0 ? match : Math.min(previousIndex, entries.length - 1);
}

export function buildUnifiedSearchResults({
  query,
  openTabs,
  closedTabs,
  allBookmarks,
  historyEntries,
  limit = 20,
}: UnifiedSearchParams): UnifiedEntry[] {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) return [];

  const combined: UnifiedEntry[] = [
    ...openTabs.filter((entry) => matchesQuery(entry, tokens)),
    ...closedTabs.filter((entry) => matchesQuery(entry, tokens)),
    ...allBookmarks.filter((entry) => matchesQuery(entry, tokens)),
    ...historyEntries,
  ];

  // Deduplicate by normalized URL while preserving priority: open tabs -> closed -> bookmarks -> history
  const seenUrls = new Set<string>();
  const results: UnifiedEntry[] = [];

  for (const item of combined) {
    const key = normalizeDedupUrl(item.url);
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);
    results.push(item);
    if (results.length >= limit) break;
  }

  return results;
}
