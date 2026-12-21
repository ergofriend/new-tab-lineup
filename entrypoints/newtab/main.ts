import { browser } from 'wxt/browser';
import { bindBookmarkCards } from './bookmark-cards';
import { bindDashboard } from './dashboard';
import { enableBackdropDismiss } from './dialogs';
import { t } from './language';
import { bindLegacyFolders } from './legacy-folders';
import {
  getRequiredElement,
  observeDashboardLayout,
  onNextFrame,
  renderBookmarksBar,
  type RowRenderOptions,
} from './render';
import { watchList } from './scroll-shadows';
import { bindSearchBox } from './search-box';
import { bookmarkShortcut, fetchBookmarks, openEntry } from './services/browser-data';
import { bindSettings } from './settings';
import { handleSearchShortcut } from './shortcuts';
import { bindToaster } from './toaster';
import type { UnifiedEntry } from './types';
import { bindUrlTooltip } from './url-tooltip';

const searchInput = getRequiredElement('search-input', HTMLInputElement);
const savedSection = getRequiredElement('saved-section', HTMLElement);
const bookmarksBarEl = getRequiredElement('bookmarks-bar', HTMLElement);
const dashboardGrid = getRequiredElement('dashboard-grid', HTMLElement);
const shell = getRequiredElement('newtab', HTMLElement);
const topLimit = getRequiredElement('top-sites-limit', HTMLSelectElement);
const savedList = getRequiredElement('saved-list', HTMLElement);
const savedStatus = getRequiredElement('saved-status', HTMLElement);
const manage = getRequiredElement('manage-bookmarks', HTMLButtonElement);
const toasts = bindToaster(getRequiredElement('file-url-toaster', HTMLOListElement), savedStatus);

function updatePageSpacing() {
  document.body.classList.toggle(
    'page-overflows',
    Math.round(shell.getBoundingClientRect().height) > window.innerHeight,
  );
}
const schedulePageSpacing = onNextFrame(updatePageSpacing);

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
      savedStatus.textContent = t(
        'ブラウザの制限で file:// を直接開けませんでした',
        'Browser restrictions prevented opening the file:// link',
      );
  } else if (fromSaved) {
    toasts.showStatus('ページを開けませんでした', 'Could not open the page', 'error');
  }
  if (entry.kind === 'tab' || entry.kind === 'closed') dashboard.scheduleTabsAndSessions();
}
const handleOpenEntry: RowRenderOptions['onOpen'] = (entry, options) =>
  void openEntryAndRecover(entry, options);
const openSavedEntry: RowRenderOptions['onOpen'] = (entry, options) =>
  void openEntryAndRecover(entry, options, true);

const search = bindSearchBox({
  input: searchInput,
  grid: dashboardGrid,
  savedSection,
  onOpen: handleOpenEntry,
});
const dashboard = bindDashboard({
  grid: dashboardGrid,
  searchInput,
  topLimit,
  onOpen: handleOpenEntry,
  onTabsChanged: search.updateSources,
});
const cards = bindBookmarkCards({
  savedList,
  searchInput,
  toasts,
  onOpen: openSavedEntry,
  onRetry: refreshBookmarks,
});
const refreshLegacy = bindLegacyFolders(
  toasts.showStatus,
  import.meta.env.FIREFOX ? getRequiredElement('open-settings', HTMLButtonElement) : manage,
);

let bookmarksRefreshTimer: number | undefined;
function scheduleBookmarksRefresh(): void {
  cards.invalidateBulk();

  if (document.visibilityState !== 'visible') return;
  window.clearTimeout(bookmarksRefreshTimer);
  bookmarksRefreshTimer = window.setTimeout(() => {
    void refreshBookmarks();
  }, 120);
}

let bookmarkRequest = 0;
async function refreshBookmarks() {
  const request = ++bookmarkRequest;
  let result: Awaited<ReturnType<typeof fetchBookmarks>>;
  try {
    result = await fetchBookmarks();
  } catch {
    if (request === bookmarkRequest) cards.showError();
    return;
  }
  if (request !== bookmarkRequest) return;
  cards.update(result.folders);
  renderBookmarksBar(bookmarksBarEl, result.bookmarksBar, handleOpenEntry);
  search.updateSources({ allBookmarks: result.allBookmarks });
}

function refreshAll() {
  window.clearTimeout(bookmarksRefreshTimer);
  void refreshBookmarks();
  dashboard.refresh();
}

function registerBrowserListeners(): void {
  browser.bookmarks?.onCreated.addListener(scheduleBookmarksRefresh);
  browser.bookmarks?.onRemoved.addListener(scheduleBookmarksRefresh);
  browser.bookmarks?.onChanged.addListener(scheduleBookmarksRefresh);
  browser.bookmarks?.onMoved.addListener(scheduleBookmarksRefresh);
  browser.bookmarks?.onChildrenReordered?.addListener(scheduleBookmarksRefresh);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      refreshAll();
    }
  });
}

document.addEventListener('keydown', (event) => {
  const isDialogOpen = !!document.querySelector('dialog[open]');
  if (
    isDialogOpen ||
    handleSearchShortcut(event, {
      searchInput,
      activeElement: document.activeElement,
      isDialogOpen,
    })
  ) {
    return;
  }

  if (event.isComposing || event.keyCode === 229) return;

  const inSaved = event.target instanceof Element && savedSection.contains(event.target);
  if (event.key === 'Escape') {
    if (toasts.cancelSwipe()) {
      event.preventDefault();
      return;
    }

    if (searchInput.value && !inSaved && !toasts.hasFocus()) {
      event.preventDefault();
      search.clear();
      return;
    }

    if (toasts.dismissFirst()) {
      event.preventDefault();
      return;
    }
  }

  if (inSaved) {
    if ((event.key === 'ArrowLeft' || event.key === 'Escape') && cards.goBack(event.target))
      event.preventDefault();
    return;
  }

  search.handleKeydown(event);
});

const shortcut = getRequiredElement('bookmark-shortcut', HTMLElement);
let keys = '';
function showManager() {
  if (!import.meta.env.FIREFOX) return;
  manage.hidden = true;
  shortcut.hidden = false;
  shortcut.textContent = t('ブックマークを管理', 'Manage bookmarks') + ' · ' + keys;
}
async function bindBookmarkManager() {
  if (import.meta.env.FIREFOX) {
    showManager();
    keys = await bookmarkShortcut();
    showManager();
  } else {
    manage.addEventListener('click', () =>
      openSavedEntry(
        { kind: 'bookmark', title: manage.textContent ?? '', url: 'chrome://bookmarks/' },
        { openInNewTab: false },
      ),
    );
  }
}

// Localize the static template before any browser data can render.
function start() {
  enableBackdropDismiss();
  bindSettings({
    dashboardGrid,
    topLimit,
    savedList,
    showStatus: toasts.showStatus,
    onTopLimitChange: () => void dashboard.refreshTopSites(),
    onUrlVisibilityChange: bindUrlTooltip(),
    onLanguageChange() {
      showManager();
      void refreshLegacy();
      savedStatus.textContent = '';
      toasts.redraw();
      cards.redraw();
      dashboard.redraw();
      search.redraw();
    },
  });
  void bindBookmarkManager();
  observeDashboardLayout(dashboardGrid);
  new ResizeObserver(schedulePageSpacing).observe(shell);
  window.addEventListener('resize', schedulePageSpacing);
  for (const list of dashboardGrid.querySelectorAll<HTMLElement>('.item-list')) watchList(list);
  registerBrowserListeners();
  refreshAll();
  void refreshLegacy();
}

start();
