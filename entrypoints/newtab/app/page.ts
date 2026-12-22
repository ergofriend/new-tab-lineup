import { computed } from '@preact/signals';
import { openEntry } from '@/shared/browser/navigation';
import type { UnifiedEntry } from '@/shared/entries';
import { createBookmarks } from '../features/bookmarks/bookmark-state';
import { createDashboard } from '../features/dashboard/dashboard-state';
import { createToaster } from '../features/notifications/toaster';
import { createSearch } from '../features/search/search-state';
import { createSettings } from '../features/settings/settings-state';
import type { OpenEntry } from '../ui/actions';
import { displayLanguage, t } from '../ui/language';

export type Page = ReturnType<typeof createPage>;

// One set of browser subscriptions per document, independent of Preact renders.
export function createPage() {
  const toasts = createToaster();
  const settings = createSettings(toasts.showStatus);
  const dashboard = createDashboard(settings.topLimit);
  const bookmarks = createBookmarks(toasts);

  async function openEntryAndRecover(
    entry: UnifiedEntry,
    options: { openInNewTab: boolean },
    fromSaved = false,
  ) {
    const result = await openEntry(entry, options);
    if (result.ok) {
      toasts.dismissFileUrls();
      return;
    }
    if (result.reason === 'file-url-blocked') {
      toasts.showFileUrls([entry.url]);
      if (fromSaved)
        toasts.status.value = t(
          'ブラウザの制限で file:// を直接開けませんでした',
          'Browser restrictions prevented opening the file:// link',
        );
    } else if (fromSaved) {
      toasts.showStatus('ページを開けませんでした', 'Could not open the page', 'error');
    }
    if (entry.kind === 'tab' || entry.kind === 'closed') dashboard.scheduleTabsAndSessions();
  }
  const handleOpenEntry: OpenEntry = (entry, options) => void openEntryAndRecover(entry, options);
  const openSavedEntry: OpenEntry = (entry, options) =>
    void openEntryAndRecover(entry, options, true);

  const search = createSearch(
    computed(() => ({
      openTabs: dashboard.openTabs.value,
      closedTabs: dashboard.closedTabs.value,
      allBookmarks: bookmarks.index.value,
    })),
    handleOpenEntry,
  );

  displayLanguage.subscribe(() => {
    toasts.status.value = '';
    toasts.redraw();
  });

  function refresh() {
    void bookmarks.refresh();
    dashboard.refresh();
  }

  return {
    bookmarks,
    dashboard,
    search,
    settings,
    toasts,
    handleOpenEntry,
    openSavedEntry,
    refresh,
  };
}
