import { batch, computed, signal } from '@preact/signals';
import { browser } from 'wxt/browser';
import { createBulkOpen } from './bulk-open';
import { createLegacyFolders } from './legacy-folders';
import { createRequestGuard, debounce } from './scheduling';
import { bookmarkShortcut, fetchBookmarks } from './services/browser-data';
import type { Toaster } from './toaster';

export type Bookmarks = ReturnType<typeof createBookmarks>;

export function createBookmarks(toasts: Toaster) {
  const data = signal<Awaited<ReturnType<typeof fetchBookmarks>>>();
  const unavailable = signal(false);
  const shortcut = signal('');
  const bulk = createBulkOpen(toasts);
  const legacy = createLegacyFolders(toasts.showStatus);
  const reads = createRequestGuard();
  const updates = debounce(() => {
    if (!document.hidden) void refresh();
  }, 120);

  function schedule() {
    bulk.invalidate();
    reads.invalidate();
    if (!document.hidden) updates.schedule();
  }

  async function refresh() {
    updates.cancel();
    const isCurrent = reads.begin();
    const next = await fetchBookmarks().catch(() => undefined);
    if (!isCurrent()) return;
    if (!next) {
      // Keep the last readable folders, but don't open a batch from a stale tree.
      bulk.invalidate();
      unavailable.value = true;
      return;
    }
    batch(() => {
      bulk.revalidate(next.folders);
      data.value = next;
      unavailable.value = false;
    });
  }

  browser.bookmarks?.onCreated.addListener(schedule);
  browser.bookmarks?.onRemoved.addListener(schedule);
  browser.bookmarks?.onChanged.addListener(schedule);
  browser.bookmarks?.onMoved.addListener(schedule);
  browser.bookmarks?.onChildrenReordered?.addListener(schedule);
  async function loadShortcut() {
    shortcut.value = await bookmarkShortcut();
  }
  if (import.meta.env.FIREFOX) void loadShortcut();
  void refresh();

  return {
    folders: computed(() => data.value?.folders),
    bar: computed(() => data.value?.bookmarksBar ?? []),
    index: computed(() => data.value?.allBookmarks ?? []),
    shortcut,
    unavailable,
    bulk,
    legacy,
    refresh,
  };
}
