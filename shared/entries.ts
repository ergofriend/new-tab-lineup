import { normalizeDedupUrl } from './urls';

export interface PageLink {
  title: string;
  url: string;
}

export interface OpenTabEntry extends PageLink {
  kind: 'tab';
  tabId: number;
  windowId?: number;
  favIconUrl?: string;
}

export interface ClosedTabEntry extends PageLink {
  kind: 'closed';
  sessionId: string;
  favIconUrl?: string;
}

export interface BookmarkEntry extends PageLink {
  kind: 'bookmark';
}

export interface HistoryEntry extends PageLink {
  kind: 'history';
}

export interface TopSiteEntry extends PageLink {
  kind: 'top';
}

export type UnifiedEntry =
  | OpenTabEntry
  | ClosedTabEntry
  | BookmarkEntry
  | HistoryEntry
  | TopSiteEntry;

export type EntryKind = UnifiedEntry['kind'];

export interface BookmarkBarItem extends PageLink {
  id: string;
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
