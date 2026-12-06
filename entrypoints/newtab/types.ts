export interface OpenTabEntry {
  kind: 'tab';
  title: string;
  url: string;
  tabId: number;
  windowId?: number;
  favIconUrl?: string;
}

export interface ClosedTabEntry {
  kind: 'closed';
  title: string;
  url: string;
  sessionId: string;
  favIconUrl?: string;
}

export interface BookmarkEntry {
  kind: 'bookmark';
  title: string;
  url: string;
}

export interface HistoryEntry {
  kind: 'history';
  title: string;
  url: string;
}

export interface TopSiteEntry {
  kind: 'top';
  title: string;
  url: string;
}

export type UnifiedEntry =
  | OpenTabEntry
  | ClosedTabEntry
  | BookmarkEntry
  | HistoryEntry
  | TopSiteEntry;

export type EntryKind = UnifiedEntry['kind'];

export interface BookmarkBarItem {
  title: string;
  url: string;
}

export interface DashboardSnapshot {
  openTabs: OpenTabEntry[];
  closedTabs: ClosedTabEntry[];
  topSites: TopSiteEntry[];
  allBookmarks: BookmarkEntry[];
  bookmarksBar: BookmarkBarItem[];
}

export interface SavedCategory {
  id: string;
  name: string;
  created: number;
  tabs: BookmarkBarItem[];
}

export type ContentsMode = 'individual' | 'always' | 'single';
