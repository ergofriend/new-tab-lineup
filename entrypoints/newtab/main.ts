import { t, quantity, setLanguage } from './language';
import { browser } from 'wxt/browser';
import {
  cancelActiveToastSwipe,
  observeDashboardLayout,
  getRequiredElement,
  getSearchOptionId,
  markToastRemoving,
  renderBookmarksBar,
  renderToastStack,
  renderSavedList,
  renderCategoryChoices,
  renderEntryList,
  updateActiveSearchResult,
  type FileUrlToastItem,
} from './render';
import { buildUnifiedSearchResults, getEntryIdentity } from './search';
import { handleSearchShortcut } from './shortcuts';
import {
  createToastTimer,
  TOAST_AUTO_DISMISS_MS,
  TOAST_COPIED_DISMISS_MS,
  TOAST_EXIT_MS,
  TOAST_MAX_VISIBLE,
  upsertToastStack,
  type ToastPauseReason,
  type ToastTimer,
} from './toast-timer';
import {
  closeTab,
  loadSavedCategories,
  onSavedCategoriesChanged,
  removeCategory,
  renameCategory,
  addCategoryPage,
  changeCategoryPage,
  isHttpUrl,
  saveCategory,
  saveListMode,
  saveContentsMode,
  fetchBookmarks,
  fetchClosedTabs,
  fetchOpenTabs,
  supportsTopSitesLimit,
  loadDashboardSnapshot,
  openEntry,
  searchHistory,
} from './services/browser-data';
import type {
  BookmarkEntry,
  SavedCategory,
  ClosedTabEntry,
  HistoryEntry,
  OpenTabEntry,
  TopSiteEntry,
  UnifiedEntry,
} from './types';

const searchInput = getRequiredElement('search-input', HTMLInputElement);
const searchBox = searchInput.closest<HTMLElement>('.search-box');
const bookmarksBarEl = getRequiredElement('bookmarks-bar', HTMLElement);
const toasterEl = getRequiredElement('file-url-toaster', HTMLOListElement);
const searchResultsSection = getRequiredElement('search-results-section', HTMLElement);
const searchResultsList = getRequiredElement('search-results-list', HTMLUListElement);
const dashboardGrid = getRequiredElement('dashboard-grid', HTMLElement);
observeDashboardLayout(dashboardGrid);

const openTabsList = getRequiredElement('open-tabs-list', HTMLUListElement);
const closedTabsList = getRequiredElement('closed-tabs-list', HTMLUListElement);
const topSitesList = getRequiredElement('top-sites-list', HTMLUListElement);

const openTabsCount = getRequiredElement('open-tabs-count', HTMLElement);
const closedTabsCount = getRequiredElement('closed-tabs-count', HTMLElement);
const closedLimit = getRequiredElement('closed-tabs-limit', HTMLSelectElement);
const closedLimitKey = 'clean-new-tab:closed-limit';
function restoreClosedLimit() {
  const savedLimit = localStorage.getItem(closedLimitKey);
  closedLimit.value = savedLimit === '5' || savedLimit === '25' ? savedLimit : '12';
}
restoreClosedLimit();
closedLimit.addEventListener('change', () => {
  localStorage.setItem(closedLimitKey, closedLimit.value);
  renderDashboard();
});
window.addEventListener('storage', (event) => {
  if (event.key === closedLimitKey || event.key === null) {
    restoreClosedLimit();
    renderDashboard();
  }
});
const topSitesCount = getRequiredElement('top-sites-count', HTMLElement);
const topLimit = getRequiredElement('top-sites-limit', HTMLSelectElement);
const topLimitKey = 'clean-new-tab:top-sites-limit';
function restoreTopLimit() {
  const stored = localStorage.getItem(topLimitKey);
  topLimit.value = Array.from(topLimit.options).some((option) => option.value === stored)
    ? String(stored)
    : '12';
}
if (supportsTopSitesLimit()) {
  restoreTopLimit();
  topLimit.hidden = false;
  topLimit.addEventListener('change', () => {
    localStorage.setItem(topLimitKey, topLimit.value);
    void refreshAll();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === topLimitKey || event.key === null) {
      restoreTopLimit();
      void refreshAll();
    }
  });
}

let openTabs: OpenTabEntry[] = [];
let closedTabs: ClosedTabEntry[] = [];
let topSites: TopSiteEntry[] = [];
let allBookmarks: BookmarkEntry[] = [];
let currentSearchResults: UnifiedEntry[] = [];
let activeResultIndex = 0;
interface ManagedToast extends FileUrlToastItem {
  timer: ToastTimer;
}

let lastSearchQuery = '';
let searchSeq = 0;
let searchTimer: number | undefined;
let toastSeq = 0;
let toastStack: ManagedToast[] = [];
const toastPauseReasons = new Set<ToastPauseReason>();
if (document.hidden) {
  toastPauseReasons.add('hidden');
}

function syncToasterExpanded(): void {
  const expanded =
    toastStack.length > 0 && (toastPauseReasons.has('hover') || toastPauseReasons.has('focus'));
  toasterEl.dataset.expanded = String(expanded);
}

function pauseAllToasts(reason: ToastPauseReason): void {
  toastPauseReasons.add(reason);
  for (const toast of toastStack) {
    toast.timer.pause(reason);
  }
  syncToasterExpanded();
}

function resumeAllToasts(reason: ToastPauseReason): void {
  toastPauseReasons.delete(reason);
  for (const toast of toastStack) {
    toast.timer.resume(reason);
  }
  syncToasterExpanded();
}

function removeToastElement(id: string, options?: { swipeOut?: boolean }): void {
  const li = markToastRemoving(toasterEl, id, options);
  if (!li) return;
  if (document.activeElement instanceof HTMLElement && li.contains(document.activeElement)) {
    document.activeElement.blur();
  }
  window.setTimeout(() => {
    li.remove();
  }, TOAST_EXIT_MS);
}

function drawFileUrlToasts(): void {
  renderToastStack(toasterEl, toastStack, {
    onCopy: (id) => {
      void copyFileToastUrls(id);
    },
    onDismiss: (id, options) => {
      dismissFileUrlToast(id, options);
    },
    onSwipeStart: () => {
      pauseAllToasts('press');
    },
    onSwipeEnd: () => {
      resumeAllToasts('press');
    },
  });
  syncToasterExpanded();
}

function showFileUrlNotice(urls: readonly string[]): void {
  if (urls.length === 0) return;
  const key = urls.join('\n');
  const existing = toastStack.find((item) => item.key === key);

  if (existing) {
    existing.copied = false;
    existing.copyFailed = false;
    const { items } = upsertToastStack(toastStack, existing, TOAST_MAX_VISIBLE);
    toastStack = items;
    existing.timer.start(TOAST_AUTO_DISMISS_MS);
    drawFileUrlToasts();
    return;
  }

  const id = 'file-url-toast-' + String(++toastSeq);
  const timer = createToastTimer(
    () => {
      dismissFileUrlToast(id);
    },
    { initialPauseReasons: toastPauseReasons },
  );
  const next: ManagedToast = {
    id,
    key,
    urls: [...urls],
    copied: false,
    timer,
  };

  const { items, evicted } = upsertToastStack(toastStack, next, TOAST_MAX_VISIBLE);
  toastStack = items;
  for (const old of evicted) {
    old.timer.stop();
    removeToastElement(old.id);
  }
  timer.start(TOAST_AUTO_DISMISS_MS);
  drawFileUrlToasts();
}

function dismissFileUrlToast(id: string, options?: { swipeOut?: boolean }): void {
  const target = toastStack.find((item) => item.id === id);
  if (!target) return;
  target.timer.stop();
  toastStack = toastStack.filter((item) => item.id !== id);
  removeToastElement(id, options);

  if (toastStack.length === 0) {
    toastPauseReasons.delete('hover');
    toastPauseReasons.delete('press');
    toastPauseReasons.delete('focus');
  }
  drawFileUrlToasts();
}

function dismissAllFileUrlToasts(): void {
  if (toastStack.length === 0) return;
  const current = toastStack;
  toastStack = [];
  for (const toast of current) {
    toast.timer.stop();
    removeToastElement(toast.id);
  }
  toastPauseReasons.delete('hover');
  toastPauseReasons.delete('press');
  toastPauseReasons.delete('focus');
  drawFileUrlToasts();
}

async function copyFileToastUrls(id: string): Promise<void> {
  const current = toastStack.find((item) => item.id === id);
  if (!current) return;
  try {
    await navigator.clipboard.writeText(current.urls.join('\n'));
    if (!toastStack.includes(current)) return;
    current.copied = true;
    current.copyFailed = false;
    drawFileUrlToasts();
    current.timer.start(TOAST_COPIED_DISMISS_MS);
  } catch {
    if (!toastStack.includes(current)) return;
    current.copied = false;
    current.copyFailed = true;
    drawFileUrlToasts();
  }
}

toasterEl.addEventListener('pointerenter', (event) => {
  if (event.pointerType === 'mouse' && toastStack.length > 0) {
    pauseAllToasts('hover');
  }
});
toasterEl.addEventListener('pointerleave', (event) => {
  if (event.pointerType === 'mouse') {
    resumeAllToasts('hover');
  }
});
toasterEl.addEventListener('pointerdown', () => {
  if (toastStack.length > 0) {
    pauseAllToasts('press');
  }
});
window.addEventListener('pointerup', () => {
  resumeAllToasts('press');
});
window.addEventListener('pointercancel', () => {
  resumeAllToasts('press');
});
toasterEl.addEventListener('focusin', () => {
  if (toastStack.length > 0) {
    pauseAllToasts('focus');
  }
});
toasterEl.addEventListener('focusout', (event) => {
  if (event.relatedTarget instanceof Node && toasterEl.contains(event.relatedTarget)) return;
  resumeAllToasts('focus');
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseAllToasts('hidden');
  else resumeAllToasts('hidden');
});

async function openEntryAndRecover(
  entry: UnifiedEntry,
  options: { openInNewTab: boolean },
): Promise<void> {
  const result = await openEntry(entry, options);
  if (result.ok) {
    dismissAllFileUrlToasts();
    return;
  }
  if (result.reason === 'file-url-blocked') {
    showFileUrlNotice([entry.url]);
  }
  if (entry.kind === 'tab' || entry.kind === 'closed') {
    scheduleTabsAndSessionsRefresh();
  }
}

function handleOpenEntry(entry: UnifiedEntry, options: { openInNewTab: boolean }): void {
  void openEntryAndRecover(entry, options);
}

async function closeOpenTab(tabId: number): Promise<void> {
  const closed = await closeTab(tabId);
  if (!closed) {
    scheduleTabsAndSessionsRefresh();
    return;
  }

  openTabs = openTabs.filter((tab) => tab.tabId !== tabId);
  renderDashboard();
  scheduleTabsAndSessionsRefresh();
}

function renderDashboard(): void {
  renderEntryList(
    openTabsList,
    openTabsCount,
    openTabs,
    t('開いているタブはありません', 'No open tabs'),
    (entry) => ({
      onOpen: handleOpenEntry,
      onClose:
        entry.kind === 'tab'
          ? () => {
              void closeOpenTab(entry.tabId);
            }
          : undefined,
    }),
  );

  renderEntryList(
    closedTabsList,
    closedTabsCount,
    closedTabs.slice(0, Number(closedLimit.value)),
    t('最近閉じたタブはありません', 'No recently closed tabs'),
    () => ({
      onOpen: handleOpenEntry,
    }),
  );

  renderEntryList(
    topSitesList,
    topSitesCount,
    topSites,
    t('履歴がまだありません', 'No browsing history yet'),
    () => ({
      onOpen: handleOpenEntry,
    }),
  );
}

function renderSearchResults(): void {
  renderEntryList(
    searchResultsList,
    null,
    currentSearchResults,
    t('一致する項目がありません', 'No matches'),
    (_entry, idx) => ({
      showBadge: true,
      showUrl: true,
      isActive: idx === activeResultIndex,
      optionId: getSearchOptionId(idx),
      onOpen: handleOpenEntry,
    }),
  );

  if (currentSearchResults.length > 0) {
    searchInput.setAttribute('aria-activedescendant', getSearchOptionId(activeResultIndex));
  } else {
    searchInput.removeAttribute('aria-activedescendant');
  }
}

function applySearchResults(
  query: string,
  historyEntries: readonly HistoryEntry[],
  preserveSelection: boolean,
): void {
  const prevSelected = preserveSelection ? currentSearchResults[activeResultIndex] : undefined;
  const prevIdentity = prevSelected ? getEntryIdentity(prevSelected) : null;
  const prevIndex = activeResultIndex;

  currentSearchResults = buildUnifiedSearchResults({
    query,
    openTabs,
    closedTabs,
    allBookmarks,
    historyEntries,
    limit: 20,
  });

  if (currentSearchResults.length === 0) {
    activeResultIndex = 0;
  } else if (prevIdentity !== null) {
    const matchedIndex = currentSearchResults.findIndex(
      (entry) => getEntryIdentity(entry) === prevIdentity,
    );
    activeResultIndex =
      matchedIndex >= 0 ? matchedIndex : Math.min(prevIndex, currentSearchResults.length - 1);
  } else {
    activeResultIndex = 0;
  }

  renderSearchResults();
}

function clearSearchState(): void {
  window.clearTimeout(searchTimer);
  ++searchSeq;
  lastSearchQuery = '';
  currentSearchResults = [];
  activeResultIndex = 0;
  searchResultsSection.classList.add('hidden');
  searchResultsList.replaceChildren();
  dashboardGrid.classList.remove('hidden');
  savedSection.hidden = false;
  searchInput.setAttribute('aria-expanded', 'false');
  searchInput.removeAttribute('aria-activedescendant');
}

async function runSearch(rawQuery: string): Promise<void> {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    clearSearchState();
    return;
  }

  const seq = ++searchSeq;
  const isSameQuery = trimmed === lastSearchQuery;
  lastSearchQuery = trimmed;

  searchResultsSection.classList.remove('hidden');
  dashboardGrid.classList.add('hidden');
  savedSection.hidden = true;
  searchInput.setAttribute('aria-expanded', 'true');

  // Render synchronous local matches immediately to avoid stale-result flash and fast-Enter races.
  if (!isSameQuery) {
    applySearchResults(trimmed, [], false);
  }

  const historyEntries = await searchHistory(trimmed, 15);
  if (seq !== searchSeq) return;

  applySearchResults(trimmed, historyEntries, true);
}

function refreshActiveSearchIfNeeded(): void {
  if (searchInput.value.trim()) {
    void runSearch(searchInput.value);
  }
}

let tabsRefreshTimer: number | undefined;
function scheduleTabsAndSessionsRefresh(): void {
  if (document.visibilityState !== 'visible') return;
  window.clearTimeout(tabsRefreshTimer);
  tabsRefreshTimer = window.setTimeout(() => {
    void refreshTabsAndSessions();
  }, 120);
}

async function refreshTabsAndSessions(): Promise<void> {
  if (document.visibilityState !== 'visible') return;
  const [tabsResult, closedResult] = await Promise.allSettled([fetchOpenTabs(), fetchClosedTabs()]);

  if (tabsResult.status === 'fulfilled') {
    openTabs = tabsResult.value;
  }
  if (closedResult.status === 'fulfilled') {
    closedTabs = closedResult.value;
  }

  renderDashboard();
  refreshActiveSearchIfNeeded();
}

let bookmarksRefreshTimer: number | undefined;
function scheduleBookmarksRefresh(): void {
  if (document.visibilityState !== 'visible') return;
  window.clearTimeout(bookmarksRefreshTimer);
  bookmarksRefreshTimer = window.setTimeout(() => {
    void refreshBookmarks();
  }, 120);
}

async function refreshBookmarks(): Promise<void> {
  if (document.visibilityState !== 'visible') return;
  try {
    const result = await fetchBookmarks();
    allBookmarks = result.allBookmarks;
    renderBookmarksBar(bookmarksBarEl, result.bookmarksBar, handleOpenEntry);
    refreshActiveSearchIfNeeded();
  } catch {
    // Keep existing bookmarks rendered when browser API is temporarily unavailable.
  }
}

let dashboardRequest = 0;
async function refreshAll(): Promise<void> {
  const request = ++dashboardRequest;
  const snapshot = await loadDashboardSnapshot(Number(topLimit.value));
  if (request !== dashboardRequest) return;
  openTabs = snapshot.openTabs;
  closedTabs = snapshot.closedTabs;
  topSites = snapshot.topSites;
  allBookmarks = snapshot.allBookmarks;

  renderBookmarksBar(bookmarksBarEl, snapshot.bookmarksBar, handleOpenEntry);
  renderDashboard();
  refreshActiveSearchIfNeeded();
}

function registerBrowserListeners(): void {
  browser.tabs.onCreated.addListener(scheduleTabsAndSessionsRefresh);
  browser.tabs.onRemoved.addListener(scheduleTabsAndSessionsRefresh);
  browser.tabs.onUpdated.addListener((_tabId, changeInfo) => {
    if (
      changeInfo.title !== undefined ||
      changeInfo.url !== undefined ||
      changeInfo.status === 'complete'
    ) {
      scheduleTabsAndSessionsRefresh();
    }
  });

  browser.sessions.onChanged.addListener(scheduleTabsAndSessionsRefresh);

  browser.bookmarks.onCreated.addListener(scheduleBookmarksRefresh);
  browser.bookmarks.onRemoved.addListener(scheduleBookmarksRefresh);
  browser.bookmarks.onChanged.addListener(scheduleBookmarksRefresh);
  browser.bookmarks.onMoved.addListener(scheduleBookmarksRefresh);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void refreshAll();
    }
  });
}

searchBox?.addEventListener('mousedown', (event) => {
  if (event.target === searchInput) return;
  if (event.target instanceof Element && event.target.closest('button')) return;
  event.preventDefault();
  searchInput.focus();
});

searchInput.addEventListener('input', () => {
  window.clearTimeout(searchTimer);
  const value = searchInput.value;
  if (!value.trim()) {
    clearSearchState();
    return;
  }
  searchTimer = window.setTimeout(() => {
    void runSearch(value);
  }, 60);
});

document.addEventListener('keydown', (event) => {
  if (
    handleSearchShortcut(event, {
      searchInput,
      activeElement: document.activeElement,
      isDialogOpen: dialog.open || pageDialog.open,
    })
  ) {
    return;
  }

  if (
    event.isComposing ||
    dialog.open ||
    pageDialog.open ||
    (event.target instanceof Element && event.target.closest('#saved-section'))
  )
    return;

  if (event.key === 'Escape' && cancelActiveToastSwipe(toasterEl)) {
    event.preventDefault();
    return;
  }

  if (
    event.key === 'Escape' &&
    toastStack.length > 0 &&
    toasterEl.contains(document.activeElement)
  ) {
    event.preventDefault();
    dismissFileUrlToast(toastStack[0].id);
    return;
  }

  if (event.key === 'Escape' && searchInput.value) {
    event.preventDefault();
    searchInput.value = '';
    clearSearchState();
    return;
  }

  if (event.key === 'Escape' && toastStack.length > 0) {
    event.preventDefault();
    dismissFileUrlToast(toastStack[0].id);
    return;
  }

  if (event.key === 'Enter' && document.activeElement === searchInput) {
    const trimmed = searchInput.value.trim();
    if (!trimmed) return;
    event.preventDefault();

    // Flush any pending debounced query synchronously so Enter never opens a stale result.
    if (trimmed !== lastSearchQuery) {
      window.clearTimeout(searchTimer);
      lastSearchQuery = trimmed;
      applySearchResults(trimmed, [], false);
    }

    const target = currentSearchResults[activeResultIndex];
    if (target) {
      handleOpenEntry(target, { openInNewTab: event.ctrlKey || event.metaKey });
    }
    return;
  }

  if (currentSearchResults.length === 0) return;

  if (event.key === 'ArrowDown') {
    event.preventDefault();
    const prevIndex = activeResultIndex;
    activeResultIndex = (activeResultIndex + 1) % currentSearchResults.length;
    updateActiveSearchResult(searchResultsList, searchInput, prevIndex, activeResultIndex);
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    const prevIndex = activeResultIndex;
    activeResultIndex =
      (activeResultIndex - 1 + currentSearchResults.length) % currentSearchResults.length;
    updateActiveSearchResult(searchResultsList, searchInput, prevIndex, activeResultIndex);
  }
});

const languageKey = 'clean-new-tab:language';
const languageSelect = getRequiredElement('ui-language', HTMLSelectElement);
// Only bind labels from the static template; user page titles and folder names are data.
const localizedLabels = Array.from(
  document.querySelectorAll<HTMLElement>('[data-en]'),
  (element) => ({
    element,
    ja: element.textContent,
    en: element.dataset.en ?? '',
  }),
);
const searchPlaceholder = searchInput.placeholder;
const accessibleLabels = Array.from(
  document.querySelectorAll<HTMLElement>('[data-en-label]'),
  (element) => ({
    element,
    ja: element.getAttribute('aria-label') ?? '',
    en: element.dataset.enLabel ?? '',
  }),
);
function applyLanguage(value: string | null) {
  const language = setLanguage(value);
  languageSelect.value = language;
  document.documentElement.lang = language;
  document.title = t('新しいタブ', 'New Tab');
  for (const { element, ja, en } of localizedLabels) element.textContent = t(ja, en);
  for (const { element, ja, en } of accessibleLabels) element.setAttribute('aria-label', t(ja, en));
  searchInput.placeholder = t(searchPlaceholder, searchInput.dataset.enPlaceholder ?? '');
}
applyLanguage(window.localStorage.getItem(languageKey));
languageSelect.addEventListener('change', () => {
  window.localStorage.setItem(languageKey, languageSelect.value);
  applyLanguage(languageSelect.value);
  savedStatus.textContent = '';
  drawFileUrlToasts();
  drawSaved();
  renderDashboard();
  refreshActiveSearchIfNeeded();
  void refreshAll();
});
registerBrowserListeners();
void refreshAll();

const savedSection = getRequiredElement('saved-section', HTMLElement);
const savedList = getRequiredElement('saved-list', HTMLElement);
const savedStatus = getRequiredElement('saved-status', HTMLElement);
const more = getRequiredElement('saved-more', HTMLButtonElement);
const limitSelect = getRequiredElement('saved-limit', HTMLSelectElement);
const contentsSelect = getRequiredElement('saved-contents', HTMLSelectElement);
const dialog = getRequiredElement('category-dialog', HTMLDialogElement);
const nameInput = getRequiredElement('category-name', HTMLInputElement);
const choices = getRequiredElement('category-choices', HTMLElement);
const form = getRequiredElement('category-form', HTMLFormElement);
const saveButton = getRequiredElement('save-category', HTMLButtonElement);
const error = getRequiredElement('category-error', HTMLElement);
let saved: Awaited<ReturnType<typeof loadSavedCategories>> = {
  categories: [],
  all: false,
  contents: 'individual',
};
let revealRest = false;
let savedRequest = 0;
const expandedCategories = new Set<string>();
let candidateTabs: OpenTabEntry[] = [];

function drawSaved() {
  const { categories, all, contents } = saved;
  limitSelect.value = all ? 'all' : 'first';
  contentsSelect.value = contents;
  getRequiredElement('saved-count', HTMLElement).textContent = quantity(
    categories.length,
    '件',
    'folder',
  );
  more.hidden = all || categories.length <= 5;
  more.textContent = revealRest
    ? t('最新5件に戻す', 'Show five newest')
    : t('残り' + (categories.length - 5) + '件を表示', 'Show ' + (categories.length - 5) + ' more');
  more.setAttribute('aria-expanded', String(revealRest));
  renderSavedList(savedList, all || revealRest ? categories : categories.slice(0, 5), {
    always: contents === 'always',
    expanded: expandedCategories,
    toggle(id) {
      const wasOpen = expandedCategories.has(id);
      if (contents === 'single') expandedCategories.clear();
      if (wasOpen) expandedCategories.delete(id);
      else expandedCategories.add(id);
      drawSaved();
    },
    open(entry, options) {
      void openSavedEntry(entry, options);
    },
    openAll(category) {
      void openSavedCategory(category);
    },
    addPage: showPageDialog,
    editPage: showPageDialog,
    removePage(folder, index) {
      void removeSavedPage(folder, index);
    },
    rename: showCategoryDialog,
    remove(category) {
      if (
        window.confirm(
          t(
            'フォルダー「' +
              category.name +
              '」を削除しますか？ 開いているタブはそのまま残ります。',
            'Delete folder “' + category.name + '”? Your open tabs will stay open.',
          ),
        )
      ) {
        void removeCategory(category.id).catch(() => {
          savedStatus.textContent = t(
            'フォルダーを削除できませんでした',
            'Could not delete the folder',
          );
        });
      }
    },
  });
}

async function openSavedEntry(entry: UnifiedEntry, options: { openInNewTab: boolean }) {
  const result = await openEntry(entry, options);
  if (result.ok) {
    dismissAllFileUrlToasts();
    return;
  }
  if (result.reason === 'file-url-blocked') {
    showFileUrlNotice([entry.url]);
    savedStatus.textContent = t(
      'ブラウザの制限で file:// を直接開けませんでした',
      'Browser restrictions prevented opening the file:// link',
    );
    return;
  }
  savedStatus.textContent = t('ページを開けませんでした', 'Could not open the page');
}
async function openSavedCategory(category: SavedCategory) {
  const results = await Promise.all(
    category.tabs.map(async (tab) => ({
      url: tab.url,
      result: await openEntry({ kind: 'bookmark', ...tab }, { openInNewTab: true }),
    })),
  );
  const blockedFileUrls = results
    .filter(({ result }) => !result.ok && result.reason === 'file-url-blocked')
    .map(({ url }) => url);
  const uniqueBlockedFileUrls = Array.from(new Set(blockedFileUrls));
  const failed = results.filter(({ result }) => !result.ok).length;

  if (uniqueBlockedFileUrls.length > 0) {
    showFileUrlNotice(uniqueBlockedFileUrls);
  } else if (failed === 0) {
    dismissAllFileUrlToasts();
  }

  if (failed === 0) {
    savedStatus.textContent = t(
      category.tabs.length + '件のタブを開きました',
      'Opened ' + quantity(category.tabs.length, '件', 'tab'),
    );
    return;
  }

  if (blockedFileUrls.length === failed) {
    savedStatus.textContent = t(
      failed + '件の file:// タブはブラウザの制限により直接開けませんでした',
      'Browser restrictions prevented opening ' + quantity(failed, '件', 'file:// tab'),
    );
    return;
  }

  savedStatus.textContent = t(
    failed + '件のタブを開けませんでした',
    'Could not open ' + quantity(failed, '件', 'tab'),
  );
}

async function refreshSaved() {
  const seq = ++savedRequest;
  try {
    const next = await loadSavedCategories();
    if (seq !== savedRequest) return;
    if (next.all !== saved.all) revealRest = false;
    if (next.contents !== saved.contents) expandedCategories.clear();
    saved = next;
    drawSaved();
  } catch {
    savedStatus.textContent = t('フォルダーを読み込めませんでした', 'Could not load folders');
  }
}

function settingsFailed() {
  savedStatus.textContent = t('表示設定を保存できませんでした', 'Could not save view settings');
  drawSaved();
}
limitSelect.addEventListener('change', () => {
  void saveListMode(limitSelect.value === 'all').catch(settingsFailed);
});
contentsSelect.addEventListener('change', () => {
  const mode = contentsSelect.value;
  if (mode === 'single' || mode === 'always' || mode === 'individual')
    void saveContentsMode(mode).catch(settingsFailed);
});
more.addEventListener('click', () => {
  revealRest = !revealRest;
  drawSaved();
});
const pageDialog = getRequiredElement('page-dialog', HTMLDialogElement);
const pageForm = getRequiredElement('page-form', HTMLFormElement);
const pageUrl = getRequiredElement('page-url', HTMLInputElement);
const pageTitle = getRequiredElement('page-title', HTMLInputElement);
const pageError = getRequiredElement('page-error', HTMLElement);
const addPageButton = getRequiredElement('add-page', HTMLButtonElement);
let pageFolder: SavedCategory;
let pageIndex: number | undefined;
function showPageDialog(folder: SavedCategory, index?: number) {
  pageFolder = folder;
  pageIndex = index;
  const page = index === undefined ? undefined : folder.tabs[index];
  pageUrl.value = page?.url ?? '';
  pageTitle.value = page?.title ?? '';
  pageError.textContent = '';
  addPageButton.textContent = page ? t('変更を保存', 'Save changes') : t('追加', 'Add');
  getRequiredElement('page-heading', HTMLElement).textContent = page
    ? t('ページを編集', 'Edit page')
    : t('「' + folder.name + '」にページを追加', 'Add a page to “' + folder.name + '”');
  pageDialog.showModal();
}
pageDialog.addEventListener('close', () => {
  if (
    pageDialog.open ||
    (document.activeElement !== document.body && document.activeElement !== null)
  )
    return;
  const openerId =
    pageIndex === undefined
      ? 'actions-' + pageFolder.id
      : 'edit-page-' + pageFolder.id + '-' + pageIndex;
  (
    document.getElementById(openerId) ?? document.getElementById('actions-' + pageFolder.id)
  )?.focus();
});
async function removeSavedPage(folder: SavedCategory, index: number) {
  const title = folder.tabs[index].title;
  if (
    !window.confirm(
      t(
        '「' + title + '」をこのフォルダーから削除しますか？',
        'Remove “' + title + '” from this folder?',
      ),
    )
  )
    return;
  try {
    await changeCategoryPage(folder, index, null);
    await refreshSaved();
    const actionId = 'delete-page-' + folder.id + '-' + index;
    if (document.activeElement === document.body || document.activeElement?.id === actionId) {
      const remaining =
        saved.categories.find((category) => category.id === folder.id)?.tabs.length ?? 0;
      const link = document.getElementById(
        'link-page-' + folder.id + '-' + Math.min(index, remaining - 1),
      );
      (
        link ??
        document.getElementById('toggle-' + folder.id) ??
        document.getElementById('actions-' + folder.id)
      )?.focus();
    }
    savedStatus.textContent = t(
      'フォルダーからページを削除しました',
      'Page removed from the folder',
    );
  } catch {
    savedStatus.textContent = t('ページを削除できませんでした', 'Could not remove the page');
  }
}
getRequiredElement('cancel-page', HTMLButtonElement).addEventListener('click', () =>
  pageDialog.close(),
);
pageForm.addEventListener('submit', (event) => {
  event.preventDefault();
  void submitPage();
});
async function submitPage() {
  if (addPageButton.disabled) return;
  const previous = pageIndex === undefined ? undefined : pageFolder.tabs[pageIndex];
  const inputUrl = pageUrl.value.trim();
  if (previous?.url !== inputUrl && !isHttpUrl(inputUrl)) {
    pageError.textContent = t(
      'https:// または http:// で始まるURLを入力してください',
      'Enter a URL starting with https:// or http://',
    );
    pageUrl.focus();
    return;
  }
  addPageButton.disabled = true;
  try {
    if (pageIndex === undefined)
      await addCategoryPage(pageFolder.id, pageUrl.value, pageTitle.value);
    else
      await changeCategoryPage(pageFolder, pageIndex, {
        url: pageUrl.value,
        title: pageTitle.value,
      });
    pageDialog.close();
    savedStatus.textContent = previous
      ? t('ページを更新しました', 'Page updated')
      : t('フォルダーにページを追加しました', 'Page added to the folder');
  } catch {
    pageError.textContent = previous
      ? t(
          '変更できませんでした。一覧からページを開き直してください。',
          'Could not apply the change. Reopen the page editor from the folder.',
        )
      : t('ページを追加できませんでした', 'Could not add the page');
  } finally {
    addPageButton.disabled = false;
  }
}
let editingId: string | undefined;
getRequiredElement('add-category', HTMLButtonElement).addEventListener('click', () =>
  showCategoryDialog(),
);
function showCategoryDialog(category?: SavedCategory) {
  editingId = category?.id;
  getRequiredElement('category-dialog-title', HTMLElement).textContent = category
    ? t('フォルダー名を変更', 'Rename folder')
    : t('タブを選んでフォルダーを作成', 'Create a folder from open tabs');
  getRequiredElement('category-tab-picker', HTMLFieldSetElement).hidden = !!category;
  saveButton.textContent = category
    ? t('変更を保存', 'Save changes')
    : t('フォルダーを作成', 'Create folder');
  candidateTabs = openTabs.slice();
  form.reset();
  nameInput.value = category?.name ?? '';
  saveButton.disabled = !category && !candidateTabs.length;
  error.textContent = '';
  renderCategoryChoices(choices, candidateTabs);
  dialog.showModal();
  nameInput.focus();
  if (category) nameInput.select();
}
getRequiredElement('cancel-category', HTMLButtonElement).addEventListener('click', () =>
  dialog.close(),
);
form.addEventListener('submit', (event) => {
  event.preventDefault();
  void submitCategory();
});
async function submitCategory() {
  const selected = Array.from(
    choices.querySelectorAll<HTMLInputElement>('input:checked'),
    (input) => candidateTabs[Number(input.value)],
  );
  if (!nameInput.value.trim()) {
    error.textContent = t('フォルダー名を入力してください', 'Enter a folder name');
    nameInput.focus();
    return;
  }
  if (!editingId && !selected.length) {
    error.textContent = t(
      'フォルダー名を入力し、保存するタブを1つ以上選んでください',
      'Enter a folder name and select at least one tab',
    );
    return;
  }
  saveButton.disabled = true;
  try {
    if (editingId) await renameCategory(editingId, nameInput.value);
    else await saveCategory(nameInput.value, selected);
    dialog.close();
    savedStatus.textContent = editingId
      ? t('フォルダー名を変更しました', 'Folder renamed')
      : t('フォルダーを保存しました', 'Folder saved');
  } catch {
    error.textContent = editingId
      ? t('フォルダー名を変更できませんでした', 'Could not rename the folder')
      : t('フォルダーを保存できませんでした', 'Could not save the folder');
  } finally {
    saveButton.disabled = false;
  }
}
onSavedCategoriesChanged(() => {
  if (document.visibilityState === 'visible') void refreshSaved();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void refreshSaved();
});
void refreshSaved();

function dismissSavedMenus(event: Event) {
  if (!(event.target instanceof Node)) return;
  for (const menu of savedSection.querySelectorAll<HTMLDetailsElement>('details[open]')) {
    if (!menu.contains(event.target)) menu.open = false;
  }
}
document.addEventListener('click', dismissSavedMenus);
document.addEventListener('focusin', dismissSavedMenus);
savedSection.addEventListener('keydown', (event) => {
  if (event.isComposing || event.key !== 'Escape' || !(event.target instanceof Element)) return;
  const menu = event.target.closest('details[open]');
  if (menu instanceof HTMLDetailsElement) {
    menu.open = false;
    menu.querySelector('summary')?.focus();
  }
});
