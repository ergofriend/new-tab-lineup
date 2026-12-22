import type {
  BookmarkEntry,
  ClosedTabEntry,
  HistoryEntry,
  OpenTabEntry,
  UnifiedEntry,
} from './entries';
import { normalizeDedupUrl } from './urls';

export interface SearchSources {
  readonly openTabs: readonly OpenTabEntry[];
  readonly closedTabs: readonly ClosedTabEntry[];
  readonly allBookmarks: readonly BookmarkEntry[];
}

interface UnifiedSearchParams extends SearchSources {
  query: string;
  historyEntries: readonly HistoryEntry[];
  limit?: number;
}

export function tokenizeQuery(rawQuery: string): string[] {
  const normalized = rawQuery.trim().toLowerCase();
  if (!normalized) return [];
  return normalized.split(/\s+/);
}

export function matchesQuery(
  entry: Pick<UnifiedEntry, 'title' | 'url'>,
  tokens: readonly string[],
): boolean {
  if (tokens.length === 0) return false;
  const titleLower = entry.title.toLowerCase();
  const urlLower = entry.url.toLowerCase();
  return tokens.every((token) => titleLower.includes(token) || urlLower.includes(token));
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
  if (!tokens.length || limit <= 0) return [];

  const seenUrls = new Set<string>();
  const results: UnifiedEntry[] = [];

  // Visit sources in priority order. The browser already filtered history.
  for (const source of [openTabs, closedTabs, allBookmarks, historyEntries]) {
    for (const item of source) {
      if (item.kind !== 'history' && !matchesQuery(item, tokens)) continue;
      const key = normalizeDedupUrl(item.url);
      if (seenUrls.has(key)) continue;
      seenUrls.add(key);
      results.push(item);
      if (results.length >= limit) return results;
    }
  }

  return results;
}
