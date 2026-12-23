import { batch, computed, signal } from '@preact/signals';
import { createRef } from 'preact';
import { fetchBookmarks, onBookmarksChanged } from '@/shared/browser/bookmarks';
import { bookmarkShortcut } from '@/shared/browser/runtime';
import { createRequestGuard, debounce } from '@/shared/scheduling';
import type { Notices } from '../../ui/actions';
import { createBulkOpen } from './bulk-open';
import { createLegacyFolders } from './legacy-folders';

export type Bookmarks = ReturnType<typeof createBookmarks>;

export interface FolderExpansion {
  path: readonly string[];
  openerId: string;
  origin?: DOMRectReadOnly;
}

export function createBookmarks(toasts: Notices) {
  const data = signal<Awaited<ReturnType<typeof fetchBookmarks>>>();
  const status = signal<'pending' | 'ready' | 'failed'>('pending');
  const shortcut = signal('');
  const expanded = signal<FolderExpansion>();
  const folderSearch = createRef<HTMLInputElement>();
  const bulk = createBulkOpen(
    toasts,
    computed(() => status.value === 'ready'),
  );
  const legacy = createLegacyFolders(toasts.showStatus);
  const reads = createRequestGuard();
  const updates = debounce(() => {
    if (!document.hidden) void refresh();
  }, 120);

  function markPending() {
    // Keep an existing error and its retry button visible until a read succeeds.
    if (status.peek() === 'ready') status.value = 'pending';
  }

  function schedule() {
    // Block new batches immediately, including clicks before the next render.
    markPending();
    bulk.invalidate();
    reads.invalidate();
    if (!document.hidden) updates.schedule();
  }

  async function refresh() {
    updates.cancel();
    markPending();
    const isCurrent = reads.begin();
    const next = await fetchBookmarks().catch(() => undefined);
    if (!isCurrent()) return;
    if (!next) {
      // Keep the last readable folders, but don't open a batch from a stale tree.
      bulk.invalidate();
      status.value = 'failed';
      return;
    }
    batch(() => {
      bulk.revalidate(next.folders);
      const path = expanded.peek()?.path;
      if (path && !next.folders.some(({ folder }) => folder.id === path[0]))
        expanded.value = undefined;
      data.value = next;
      status.value = 'ready';
    });
  }

  async function loadShortcut() {
    shortcut.value = await bookmarkShortcut();
  }

  onBookmarksChanged(schedule);
  if (import.meta.env.FIREFOX) void loadShortcut();
  void refresh();

  return {
    folders: computed(() => data.value?.folders),
    bar: computed(() => data.value?.bookmarksBar ?? []),
    index: computed(() => data.value?.allBookmarks ?? []),
    shortcut,
    expanded,
    folderSearch,
    unavailable: computed(() => status.value === 'failed'),
    bulk,
    legacy,
    refresh,
  };
}
