import { browser, type Browser } from 'wxt/browser';
import type { BookmarkBarItem, BookmarkEntry } from '../entries';
import { formatHost, isNavigableUrl } from '../urls';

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

function findBookmarksBarNode(tree: readonly BookmarkNode[]): BookmarkNode | undefined {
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

export function extractBookmarksBar(tree: readonly BookmarkNode[]): BookmarkBarItem[] {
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

// Omnibox searches need no toolbar items or folder cards.
export async function fetchBookmarkIndex() {
  return flattenBookmarks(await browser.bookmarks.getTree());
}

export async function fetchBookmarks() {
  const tree = await browser.bookmarks.getTree();
  return {
    allBookmarks: flattenBookmarks(tree),
    bookmarksBar: extractBookmarksBar(tree),
    folders: bookmarkFolders(tree),
  };
}

export function onBookmarksChanged(refresh: () => void) {
  browser.bookmarks?.onCreated.addListener(refresh);
  browser.bookmarks?.onRemoved.addListener(refresh);
  browser.bookmarks?.onChanged.addListener(refresh);
  browser.bookmarks?.onMoved.addListener(refresh);
  browser.bookmarks?.onChildrenReordered?.addListener(refresh);
}
