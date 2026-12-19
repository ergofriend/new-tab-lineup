import { t, quantity, setLanguage } from './language';
import { browser } from 'wxt/browser';
import {
  cancelActiveToastSwipe,
  createAlertIconSvg,
  createFolderLayout,
  getRequiredElement,
  getSearchOptionId,
  markToastRemoving,
  observeDashboardLayout,
  onNextFrame,
  renderBookmarksBar,
  renderToastStack,
  renderSavedList,
  renderCategoryChoices,
  renderEntryList,
  updateActiveSearchResult,
  type ToastItem,
} from './render';
import { buildUnifiedSearchResults, getEntryIdentity } from './search';
import { handleSearchShortcut } from './shortcuts';
import {
  createToastTimer,
  TOAST_AUTO_DISMISS_MS,
  TOAST_COPIED_DISMISS_MS,
  TOAST_EXIT_MS,
  TOAST_MAX_VISIBLE,
  TOAST_STATUS_DISMISS_MS,
  upsertToastStack,
  type ToastPauseReason,
  type ToastTimer,
} from './toast-timer';
import {
  closeTab,
  loadSavedCategories,
  moveCategory,
  onSavedCategoriesChanged,
  removeCategory,
  renameCategory,
  addCategoryPage,
  changeCategoryPage,
  isHttpUrl,
  saveCategory,
  savePageLimit,
  fetchBookmarks,
  fetchClosedTabs,
  fetchOpenTabs,
  getDisplayLanguage,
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
const shell = getRequiredElement('newtab', HTMLElement);
function updatePageSpacing() {
  document.body.classList.toggle(
    'page-overflows',
    Math.round(shell.getBoundingClientRect().height) > window.innerHeight,
  );
}
const schedulePageSpacing = onNextFrame(updatePageSpacing);
new ResizeObserver(schedulePageSpacing).observe(shell);
window.addEventListener('resize', schedulePageSpacing);

const openTabsList = getRequiredElement('open-tabs-list', HTMLUListElement);
const closedTabsList = getRequiredElement('closed-tabs-list', HTMLUListElement);
const topSitesList = getRequiredElement('top-sites-list', HTMLUListElement);

const openTabsCount = getRequiredElement('open-tabs-count', HTMLElement);
const closedTabsCount = getRequiredElement('closed-tabs-count', HTMLElement);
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
type ManagedToast = ToastItem & {
  timer: ToastTimer;
};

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
  const existing = toastStack.find((item) => item.kind !== 'status' && item.key === key);

  if (existing && existing.kind !== 'status') {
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
    kind: 'file-url',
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

function showStatusToast(
  messageJa: string,
  messageEn: string,
  tone: 'default' | 'error' = 'default',
): void {
  const key = `status:${tone}:${messageEn}`;
  const duration = tone === 'error' ? TOAST_AUTO_DISMISS_MS : TOAST_STATUS_DISMISS_MS;
  const existing = toastStack.find((item) => item.kind === 'status' && item.key === key);

  if (existing && existing.kind === 'status') {
    existing.messageJa = messageJa;
    existing.messageEn = messageEn;
    const { items } = upsertToastStack(toastStack, existing, TOAST_MAX_VISIBLE);
    toastStack = items;
    existing.timer.start(duration);
    drawFileUrlToasts();
    return;
  }

  const id = 'status-toast-' + String(++toastSeq);
  const timer = createToastTimer(
    () => {
      dismissFileUrlToast(id);
    },
    { initialPauseReasons: toastPauseReasons },
  );
  const next: ManagedToast = {
    kind: 'status',
    id,
    key,
    messageJa,
    messageEn,
    tone,
    timer,
  };

  const { items, evicted } = upsertToastStack(toastStack, next, TOAST_MAX_VISIBLE);
  toastStack = items;
  for (const old of evicted) {
    old.timer.stop();
    removeToastElement(old.id);
  }
  timer.start(duration);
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
  const fileToasts = toastStack.filter((item) => item.kind !== 'status');
  if (fileToasts.length === 0) return;
  toastStack = toastStack.filter((item) => item.kind === 'status');
  for (const toast of fileToasts) {
    toast.timer.stop();
    removeToastElement(toast.id);
  }
  if (toastStack.length === 0) {
    toastPauseReasons.delete('hover');
    toastPauseReasons.delete('press');
    toastPauseReasons.delete('focus');
  }
  drawFileUrlToasts();
}

async function copyFileToastUrls(id: string): Promise<void> {
  const current = toastStack.find((item) => item.id === id);
  if (!current || current.kind === 'status') return;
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
  const focused = openTabsList.contains(document.activeElement) ? document.activeElement : null;
  const tab = focused?.closest('li');
  const index = tab ? Array.from(openTabsList.children).indexOf(tab) : -1;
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

  if (focused && index >= 0) {
    const neighbor = openTabsList.children[Math.min(index, openTabs.length - 1)];
    const fallback = focused === tab ? neighbor : neighbor?.querySelector('.close-btn');
    const target = document.getElementById(focused.id) ?? fallback;
    (target instanceof HTMLElement ? target : searchInput).focus({ preventScroll: true });
  }

  renderEntryList(
    closedTabsList,
    closedTabsCount,
    closedTabs,
    t('最近閉じたタブはありません', 'No recently closed tabs'),
    () => ({
      onOpen: handleOpenEntry,
    }),
  );

  dashboardGrid.style.setProperty(
    '--dashboard-rows',
    String(Math.min(12, Math.max(5, topSites.length))),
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
  if (settingsDialog.open) return;
  if (
    handleSearchShortcut(event, {
      searchInput,
      activeElement: document.activeElement,
      isDialogOpen: dialog.open || pageDialog.open || confirmDialog.open,
    })
  ) {
    return;
  }

  if (
    event.isComposing ||
    dialog.open ||
    pageDialog.open ||
    confirmDialog.open ||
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

const settingsDialog = getRequiredElement('settings-dialog', HTMLDialogElement);
const openSettings = getRequiredElement('open-settings', HTMLButtonElement);
openSettings.addEventListener('click', () => settingsDialog.showModal());
const closeSettings = getRequiredElement('close-settings', HTMLButtonElement);
closeSettings.addEventListener('click', () => settingsDialog.close());
attachBackdropDismiss(settingsDialog);
settingsDialog.addEventListener('close', () => {
  if (!settingsDialog.open) openSettings.focus();
});

function bindDashboardSwitch(id: string, apply: (enabled: boolean) => void) {
  const control = getRequiredElement(id, HTMLInputElement);
  const key = 'clean-new-tab:' + id;
  function restore() {
    control.checked = localStorage.getItem(key) !== 'false';
    apply(control.checked);
  }
  restore();
  control.addEventListener('change', () => {
    apply(control.checked);
    localStorage.setItem(key, String(control.checked));
  });
  window.addEventListener('storage', (event) => {
    if (event.key === key || event.key === null) restore();
  });
}
const openTabsPanel = getRequiredElement('open-tabs-panel', HTMLElement);
bindDashboardSwitch('show-open-tabs', (enabled) => {
  openTabsPanel.hidden = !enabled;
});
bindDashboardSwitch('card-scroll', (enabled) => {
  dashboardGrid.classList.toggle('expand-cards', !enabled);
});

const languageKey = 'clean-new-tab:language';
// Only bind labels from the static template; user page titles and folder names are data.
const localizedLabels = Array.from(
  document.querySelectorAll<HTMLElement>('[data-en]'),
  (element) => ({
    element,
    ja: element.textContent,
    en: element.dataset.en ?? '',
  }),
);
const localizedPlaceholders = Array.from(
  document.querySelectorAll<HTMLInputElement>('[data-en-placeholder]'),
  (element) => ({
    element,
    ja: element.placeholder,
    en: element.dataset.enPlaceholder ?? '',
  }),
);
const accessibleLabels = Array.from(
  document.querySelectorAll<HTMLElement>('[data-en-label]'),
  (element) => ({
    element,
    ja: element.getAttribute('aria-label') ?? '',
    en: element.dataset.enLabel ?? '',
  }),
);
function applyLanguage(value: string | null) {
  const language = getDisplayLanguage(value);
  setLanguage(language);
  showLanguage(language);
  document.documentElement.lang = language;
  document.title = t('新しいタブ', 'New Tab');
  for (const { element, ja, en } of localizedLabels) element.textContent = t(ja, en);
  for (const { element, ja, en } of accessibleLabels) element.setAttribute('aria-label', t(ja, en));
  for (const { element, ja, en } of localizedPlaceholders) element.placeholder = t(ja, en);
}
const showLanguage = bindSettingMenu('ui-language', async (value) => {
  // An explicit choice overrides future browser locale changes, even if it matches today.
  localStorage.setItem(languageKey, value);
  if (value === document.documentElement.lang) return;
  applyLanguage(value);
  savedStatus.textContent = '';
  drawFileUrlToasts();
  drawSaved();
  renderDashboard();
  refreshActiveSearchIfNeeded();
  void refreshAll();
});
applyLanguage(localStorage.getItem(languageKey));
registerBrowserListeners();
void refreshAll();

const savedSection = getRequiredElement('saved-section', HTMLElement);
const savedList = getRequiredElement('saved-list', HTMLElement);
const measureFolders = createFolderLayout(savedList);
const savedStatus = getRequiredElement('saved-status', HTMLElement);

function bindSettingMenu(id: string, save: (value: string, previous: string) => Promise<void>) {
  const trigger = getRequiredElement(id, HTMLButtonElement);
  const menu = getRequiredElement(id + '-menu', HTMLElement);
  const label = getRequiredElement(id + '-value', HTMLElement);
  const items = Array.from(menu.querySelectorAll('button'));
  function select(value: string) {
    trigger.value = value;
    for (const item of items) {
      item.setAttribute('aria-checked', String(item.value === value));
      if (item.value === value) label.textContent = item.textContent.trim();
    }
  }
  function position() {
    if (!menu.matches(':popover-open')) return;
    const box = trigger.getBoundingClientRect();
    const dialog = settingsDialog.getBoundingClientRect();
    const top = Math.max(0, dialog.top + settingsDialog.clientTop);
    const bottom = Math.min(
      window.innerHeight,
      dialog.top + settingsDialog.clientTop + settingsDialog.clientHeight,
    );
    if (box.bottom <= top || box.top >= bottom) {
      const ownsFocus = menu.contains(document.activeElement) || document.activeElement === trigger;
      menu.hidePopover();
      if (ownsFocus) {
        const controls = settingsDialog.querySelectorAll<HTMLElement>(
          'input, button:not([role="menuitemradio"])',
        );
        const visible = Array.from(controls).filter((control) => {
          const rect = control.getBoundingClientRect();
          return rect.height > 0 && rect.bottom > top && rect.top < bottom;
        });
        if (box.top >= bottom) visible.reverse();
        const target = visible.find((control) => {
          const rect = control.getBoundingClientRect();
          return rect.top >= top && rect.bottom <= bottom;
        });
        (target ?? visible[0] ?? settingsDialog).focus({ preventScroll: true });
      }
      return;
    }
    const above = box.top - 14;
    const below = window.innerHeight - box.bottom - 14;
    menu.style.width = box.width + 'px';
    const up = below < menu.scrollHeight && above > below;
    menu.style.maxHeight = Math.max(0, up ? above : below) + 'px';
    menu.style.left = box.left + 'px';
    menu.style.top = (up ? box.top - menu.offsetHeight - 6 : box.bottom + 6) + 'px';
    if (menu.contains(document.activeElement))
      document.activeElement?.scrollIntoView({ block: 'nearest' });
  }
  menu.addEventListener('beforetoggle', (event) => {
    trigger.setAttribute('aria-expanded', String(event.newState === 'open'));
    if (event.newState === 'open') requestAnimationFrame(position);
  });
  menu.addEventListener('toggle', () => {
    if (!menu.matches(':popover-open')) return;
    position();
    if (!menu.matches(':popover-open')) return;
    const selected = items.find((item) => item.value === trigger.value);
    selected?.focus({ preventScroll: true });
    selected?.scrollIntoView({ block: 'nearest' });
  });
  settingsDialog.addEventListener('scroll', position);
  settingsDialog.addEventListener('transitionend', position);
  window.addEventListener('resize', position);
  trigger.addEventListener('keydown', (event) => {
    if (event.isComposing || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    if (!menu.matches(':popover-open')) trigger.click();
  });
  menu.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Tab' || event.key === 'Escape') {
      // The page count is the last control in the dialog. Wrap forward Tab inside it.
      const wrap = event.key === 'Tab' && !event.shiftKey && trigger.id === 'saved-limit';
      if (event.key === 'Escape' || wrap) event.preventDefault();
      menu.hidePopover();
      (wrap ? closeSettings : trigger).focus();
      return;
    }
    const current = items.findIndex((item) => item === document.activeElement);
    const next: Record<string, number> = {
      ArrowDown: (current + 1) % items.length,
      ArrowUp: (current + items.length - 1) % items.length,
      Home: 0,
      End: items.length - 1,
    };
    if (Object.hasOwn(next, event.key)) {
      event.preventDefault();
      items[next[event.key]].focus();
    }
  });
  for (const item of items)
    item.addEventListener('click', () => {
      // Scroll and resize events may still be queued when Enter activates the item.
      position();
      if (!menu.matches(':popover-open')) return;
      menu.hidePopover();
      trigger.focus();
      const previous = trigger.value;
      select(item.value);
      void save(item.value, previous).catch(settingsFailed);
    });
  return select;
}
const showPageLimit = bindSettingMenu('saved-limit', async (value, previous) => {
  if (value === previous) return;
  const limit = value === 'all' ? value : Number(value);
  if (limit === 'all' || limit === 0 || limit === 3 || limit === 5 || limit === 10) {
    await savePageLimit(limit);
    await refreshSaved();
  }
});
const dialog = getRequiredElement('category-dialog', HTMLDialogElement);
const nameInput = getRequiredElement('category-name', HTMLInputElement);
const choices = getRequiredElement('category-choices', HTMLElement);
const selectedCountEl = getRequiredElement('category-selected-count', HTMLElement);
const toggleAllButton = getRequiredElement('category-toggle-all', HTMLButtonElement);
const form = getRequiredElement('category-form', HTMLFormElement);
const saveButton = getRequiredElement('save-category', HTMLButtonElement);
const error = getRequiredElement('category-error', HTMLElement);
const confirmDialog = getRequiredElement('confirm-dialog', HTMLDialogElement);
const confirmForm = getRequiredElement('confirm-form', HTMLFormElement);
const confirmTitle = getRequiredElement('confirm-title', HTMLElement);
const confirmMessage = getRequiredElement('confirm-message', HTMLElement);
const cancelConfirmButton = getRequiredElement('cancel-confirm', HTMLButtonElement);
const acceptConfirmButton = getRequiredElement('accept-confirm', HTMLButtonElement);
let saved: Awaited<ReturnType<typeof loadSavedCategories>> = {
  categories: [],
  pageLimit: 5,
};
const expandedPages = new Set<string>();
let savedRequest = 0;
const expandedCategories = new Set<string>();
let candidateTabs: OpenTabEntry[] = [];

function isFinePointer(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches;
}

function attachBackdropDismiss(dialogEl: HTMLDialogElement): void {
  let pointerDownOnBackdrop = false;
  function onBackdrop(event: MouseEvent) {
    if (event.target !== dialogEl) return false;
    const rect = dialogEl.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  }
  dialogEl.addEventListener('pointerdown', (event) => {
    pointerDownOnBackdrop = onBackdrop(event);
  });
  dialogEl.addEventListener('click', (event) => {
    if (pointerDownOnBackdrop && onBackdrop(event)) {
      dialogEl.close('cancel');
    }
    pointerDownOnBackdrop = false;
  });
}

function setFormError(
  errorEl: HTMLElement,
  message: string,
  invalidInput?: HTMLInputElement,
): void {
  const text = document.createElement('span');
  text.textContent = message;
  errorEl.replaceChildren(createAlertIconSvg(15, 'form-error-icon'), text);
  if (invalidInput) {
    invalidInput.setAttribute('aria-invalid', 'true');
    invalidInput.setAttribute('aria-describedby', errorEl.id);
  }
}

function clearFormError(errorEl: HTMLElement, ...inputs: HTMLInputElement[]): void {
  errorEl.replaceChildren();
  for (const input of inputs) {
    input.removeAttribute('aria-invalid');
    if (input.getAttribute('aria-describedby') === errorEl.id) {
      input.removeAttribute('aria-describedby');
    }
  }
}

function announceSavedStatus(
  messageJa: string,
  messageEn: string,
  options: { tone?: 'default' | 'error'; toast?: boolean } = {},
): void {
  savedStatus.textContent = options.toast === false ? t(messageJa, messageEn) : '';
  if (options.toast !== false) {
    showStatusToast(messageJa, messageEn, options.tone ?? 'default');
  }
}

let pendingConfirmResolve: ((confirmed: boolean) => void) | null = null;
let confirmOpenerId: string | null = null;

function confirmAction(options: {
  title: string;
  message: string;
  confirmLabel: string;
  openerId?: string | null;
}): Promise<boolean> {
  if (pendingConfirmResolve) {
    pendingConfirmResolve(false);
    pendingConfirmResolve = null;
  }
  confirmOpenerId = options.openerId ?? null;
  confirmTitle.textContent = options.title;
  confirmMessage.textContent = options.message;
  acceptConfirmButton.textContent = options.confirmLabel;
  confirmDialog.returnValue = 'cancel';
  confirmDialog.showModal();
  cancelConfirmButton.focus();
  return new Promise((resolve) => {
    pendingConfirmResolve = resolve;
  });
}

cancelConfirmButton.addEventListener('click', () => {
  confirmDialog.close('cancel');
});
confirmForm.addEventListener('submit', (event) => {
  event.preventDefault();
  confirmDialog.close('confirm');
});
confirmDialog.addEventListener('close', () => {
  const confirmed = confirmDialog.returnValue === 'confirm';
  const resolve = pendingConfirmResolve;
  const openerId = confirmOpenerId;
  pendingConfirmResolve = null;
  confirmOpenerId = null;
  if (!confirmed && openerId) {
    document.getElementById(openerId)?.focus({ preventScroll: true });
  }
  resolve?.(confirmed);
});
attachBackdropDismiss(confirmDialog);

function updateCategorySelectionMeta(): void {
  const inputs = Array.from(choices.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
  const total = inputs.length;
  const checked = inputs.filter((input) => input.checked).length;
  if (total === 0) {
    selectedCountEl.textContent = '';
    toggleAllButton.hidden = true;
    return;
  }
  selectedCountEl.textContent = t(
    `${checked} / ${total} 件選択`,
    `${checked} of ${total} selected`,
  );
  toggleAllButton.hidden = false;
  const allChecked = checked === total;
  toggleAllButton.textContent = allChecked
    ? t('選択を解除', 'Clear all')
    : t('すべて選択', 'Select all');
}

toggleAllButton.addEventListener('click', () => {
  const inputs = Array.from(choices.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
  if (!inputs.length) return;
  const selectAll = inputs.some((input) => !input.checked);
  for (const input of inputs) input.checked = selectAll;
  updateCategorySelectionMeta();
  if (selectAll && error.textContent) {
    clearFormError(error, nameInput);
  }
});

choices.addEventListener('change', () => {
  updateCategorySelectionMeta();
  if (error.textContent && choices.querySelector('input:checked')) {
    clearFormError(error, nameInput);
  }
});

async function moveSavedFolder(id: string, targetId: string) {
  try {
    await moveCategory(id, targetId);
    await refreshSaved();
    const position = saved.categories.findIndex((folder) => folder.id === id) + 1;
    if (position)
      announceSavedStatus(
        'フォルダーを' + position + '番目に移動しました',
        'Moved folder to position ' + position,
        { toast: false },
      );
    document.getElementById('actions-' + id)?.focus();
  } catch {
    announceSavedStatus('フォルダーを移動できませんでした', 'Could not move folder', {
      tone: 'error',
    });
  }
}

let draggedFolder: HTMLElement | null = null;
let dropFolder: HTMLElement | null = null;
function clearFolderDrag() {
  draggedFolder?.classList.remove('dragging');
  dropFolder?.removeAttribute('data-drop');
  draggedFolder = dropFolder = null;
}

// Keep touch panning native. The actions menu also works without a drag gesture.
savedList.addEventListener('pointerdown', (event) => {
  if (!(event.target instanceof Element)) return;
  const header = event.target.closest<HTMLElement>('.saved-row');
  if (!header) return;
  header.draggable =
    event.pointerType !== 'touch' &&
    event.button === 0 &&
    savedList.childElementCount > 1 &&
    !event.target.closest('.open-all-btn,.set-actions');
});
savedList.addEventListener('dragstart', (event) => {
  if (
    !(event.target instanceof HTMLElement) ||
    !event.target.matches('.saved-row') ||
    !event.dataTransfer
  )
    return;
  draggedFolder = event.target.closest('.saved-folder');
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('application/x-new-tab-folder', 'move');
  draggedFolder?.classList.add('dragging');
});
function updateFolderDrop(event: DragEvent) {
  if (!draggedFolder || !(event.target instanceof Element)) return;
  const target = event.target.closest<HTMLElement>('.saved-folder');
  if (target !== dropFolder) {
    dropFolder?.removeAttribute('data-drop');
    dropFolder = target === draggedFolder ? null : target;
    if (dropFolder) {
      const later =
        draggedFolder.compareDocumentPosition(dropFolder) & Node.DOCUMENT_POSITION_FOLLOWING;
      dropFolder.dataset.drop = later
        ? t('この後に移動', 'Move after')
        : t('この前に移動', 'Move before');
    }
  }
  if (!dropFolder) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
}
savedList.addEventListener('dragenter', updateFolderDrop);
savedList.addEventListener('dragover', updateFolderDrop);
savedList.addEventListener('dragleave', (event) => {
  if (!(event.relatedTarget instanceof Node) || !savedList.contains(event.relatedTarget)) {
    dropFolder?.removeAttribute('data-drop');
    dropFolder = null;
  }
});
savedList.addEventListener('drop', (event) => {
  const id = draggedFolder?.dataset.folderId;
  const targetId = dropFolder?.dataset.folderId;
  if (!id || !targetId) return;
  event.preventDefault();
  clearFolderDrag();
  void moveSavedFolder(id, targetId);
});
savedList.addEventListener('dragend', clearFolderDrag);

function drawSaved() {
  clearFolderDrag();
  const { categories, pageLimit } = saved;
  showPageLimit(String(pageLimit));
  getRequiredElement('saved-count', HTMLElement).textContent = quantity(
    categories.length,
    '件',
    'folder',
  );
  renderSavedList(savedList, categories, {
    pageLimit,
    expandedPages,
    togglePages(id) {
      if (expandedPages.has(id)) expandedPages.delete(id);
      else expandedPages.add(id);
    },
    expanded: expandedCategories,
    toggle(id) {
      const wasOpen = expandedCategories.has(id);
      if (wasOpen) expandedCategories.delete(id);
      else expandedCategories.add(id);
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
    move(id, targetId) {
      void moveSavedFolder(id, targetId);
    },
    remove(category) {
      void removeSavedCategory(category);
    },
    onCreateFolder() {
      showCategoryDialog(undefined, 'empty-create-folder');
    },
  });
  measureFolders();
}

async function removeSavedCategory(category: SavedCategory) {
  const visibleIndex = saved.categories.findIndex((item) => item.id === category.id);
  const confirmed = await confirmAction({
    title: t('フォルダーを削除', 'Delete folder'),
    message: t(
      'フォルダー「' + category.name + '」を削除しますか？ 開いているタブはそのまま残ります。',
      'Delete folder “' + category.name + '”? Your open tabs will stay open.',
    ),
    confirmLabel: t('フォルダーを削除', 'Delete folder'),
    openerId: 'actions-' + category.id,
  });
  if (!confirmed) return;
  try {
    await removeCategory(category.id);
    expandedCategories.delete(category.id);
    await refreshSaved();
    const nextCategory =
      saved.categories[Math.min(visibleIndex, saved.categories.length - 1)] ?? saved.categories[0];
    if (nextCategory) {
      (
        document.getElementById('toggle-' + nextCategory.id) ??
        document.getElementById('actions-' + nextCategory.id)
      )?.focus({ preventScroll: true });
    } else {
      getRequiredElement('add-category', HTMLButtonElement).focus({ preventScroll: true });
    }
    announceSavedStatus('フォルダーを削除しました', 'Folder deleted');
  } catch {
    announceSavedStatus('フォルダーを削除できませんでした', 'Could not delete the folder', {
      tone: 'error',
    });
  }
}

async function openSavedEntry(entry: UnifiedEntry, options: { openInNewTab: boolean }) {
  const result = await openEntry(entry, options);
  if (result.ok) {
    dismissAllFileUrlToasts();
    return;
  }
  if (result.reason === 'file-url-blocked') {
    showFileUrlNotice([entry.url]);
    announceSavedStatus(
      'ブラウザの制限で file:// を直接開けませんでした',
      'Browser restrictions prevented opening the file:// link',
      { toast: false },
    );
    return;
  }
  announceSavedStatus('ページを開けませんでした', 'Could not open the page', { tone: 'error' });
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
    announceSavedStatus(
      category.tabs.length + '件のタブを開きました',
      'Opened ' + quantity(category.tabs.length, '件', 'tab'),
    );
    return;
  }

  if (blockedFileUrls.length === failed) {
    announceSavedStatus(
      failed + '件の file:// タブはブラウザの制限により直接開けませんでした',
      'Browser restrictions prevented opening ' + quantity(failed, '件', 'file:// tab'),
      { toast: false },
    );
    return;
  }

  announceSavedStatus(
    failed + '件のタブを開けませんでした',
    'Could not open ' + quantity(failed, '件', 'tab'),
    { tone: 'error' },
  );
}

async function refreshSaved() {
  const seq = ++savedRequest;
  try {
    const next = await loadSavedCategories();
    if (seq !== savedRequest) return;
    const changed = next.pageLimit !== saved.pageLimit;
    if (changed) {
      expandedPages.clear();
      expandedCategories.clear();
    }
    const previousIds = new Set(saved.categories.map((folder) => folder.id));
    for (const folder of next.categories) {
      if (next.pageLimit !== 0 && (changed || !previousIds.has(folder.id)))
        expandedCategories.add(folder.id);
    }
    for (const id of expandedPages) {
      const folder = next.categories.find((item) => item.id === id);
      if (!folder || next.pageLimit === 'all' || folder.tabs.length <= next.pageLimit)
        expandedPages.delete(id);
    }
    saved = next;
    drawSaved();
  } catch {
    announceSavedStatus('フォルダーを読み込めませんでした', 'Could not load folders', {
      tone: 'error',
    });
  }
}

function settingsFailed() {
  announceSavedStatus('表示設定を保存できませんでした', 'Could not save view settings', {
    tone: 'error',
  });
  drawSaved();
}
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
  clearFormError(pageError, pageUrl, pageTitle);
  addPageButton.textContent = page ? t('変更を保存', 'Save changes') : t('追加', 'Add');
  getRequiredElement('page-heading', HTMLElement).textContent = page
    ? t('ページを編集', 'Edit page')
    : t('「' + folder.name + '」にページを追加', 'Add a page to “' + folder.name + '”');
  pageDialog.showModal();
  if (isFinePointer()) {
    pageUrl.focus();
    if (page) pageUrl.select();
  }
}
pageUrl.addEventListener('input', () => {
  if (pageError.textContent) {
    clearFormError(pageError, pageUrl);
  }
});
attachBackdropDismiss(pageDialog);
pageDialog.addEventListener('close', () => {
  const active = document.activeElement;
  // Firefox can retain focus inside the closing dialog during its exit transition.
  if (pageDialog.open || (active && active !== document.body && !pageDialog.contains(active)))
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
  const actionId = 'delete-page-' + folder.id + '-' + index;
  const confirmed = await confirmAction({
    title: t('ページを削除', 'Remove page'),
    message: t(
      '「' + title + '」をこのフォルダーから削除しますか？',
      'Remove “' + title + '” from this folder?',
    ),
    confirmLabel: t('削除', 'Remove'),
    openerId: actionId,
  });
  if (!confirmed) return;
  try {
    await changeCategoryPage(folder, index, null);
    await refreshSaved();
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
    announceSavedStatus('フォルダーからページを削除しました', 'Page removed from the folder');
  } catch {
    announceSavedStatus('ページを削除できませんでした', 'Could not remove the page', {
      tone: 'error',
    });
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
    setFormError(
      pageError,
      t(
        'https:// または http:// で始まるURLを入力してください',
        'Enter a URL starting with https:// or http://',
      ),
      pageUrl,
    );
    pageUrl.focus();
    return;
  }
  const idleLabel = previous ? t('変更を保存', 'Save changes') : t('追加', 'Add');
  addPageButton.disabled = true;
  addPageButton.textContent = previous ? t('保存中…', 'Saving…') : t('追加中…', 'Adding…');
  try {
    if (pageIndex === undefined)
      await addCategoryPage(pageFolder.id, pageUrl.value, pageTitle.value);
    else
      await changeCategoryPage(pageFolder, pageIndex, {
        url: pageUrl.value,
        title: pageTitle.value,
      });
    await refreshSaved();
    pageDialog.close();
    announceSavedStatus(
      previous ? 'ページを更新しました' : 'フォルダーにページを追加しました',
      previous ? 'Page updated' : 'Page added to the folder',
    );
  } catch {
    setFormError(
      pageError,
      previous
        ? t(
            '変更できませんでした。一覧からページを開き直してください。',
            'Could not apply the change. Reopen the page editor from the folder.',
          )
        : t('ページを追加できませんでした', 'Could not add the page'),
    );
  } finally {
    addPageButton.disabled = false;
    addPageButton.textContent = idleLabel;
  }
}
let editingId: string | undefined;
let categoryOpenerId: string | null = null;
getRequiredElement('add-category', HTMLButtonElement).addEventListener('click', () =>
  showCategoryDialog(),
);
function showCategoryDialog(category?: SavedCategory, openerId = 'add-category') {
  editingId = category?.id;
  categoryOpenerId = category ? 'actions-' + category.id : openerId;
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
  clearFormError(error, nameInput);
  renderCategoryChoices(choices, candidateTabs);
  updateCategorySelectionMeta();
  dialog.showModal();
  if (isFinePointer()) {
    nameInput.focus();
    if (category) nameInput.select();
  }
}
nameInput.addEventListener('input', () => {
  if (error.textContent && nameInput.value.trim()) {
    clearFormError(error, nameInput);
  }
});
attachBackdropDismiss(dialog);
dialog.addEventListener('close', () => {
  if (dialog.open) return;
  const targetId = categoryOpenerId;
  categoryOpenerId = null;
  const target =
    (targetId ? document.getElementById(targetId) : null) ??
    document.getElementById('add-category');
  target?.focus({ preventScroll: true });
});
getRequiredElement('cancel-category', HTMLButtonElement).addEventListener('click', () =>
  dialog.close(),
);
form.addEventListener('submit', (event) => {
  event.preventDefault();
  void submitCategory();
});
async function submitCategory() {
  if (saveButton.disabled) return;
  const selected = Array.from(
    choices.querySelectorAll<HTMLInputElement>('input:checked'),
    (input) => candidateTabs[Number(input.value)],
  );
  if (!nameInput.value.trim()) {
    setFormError(error, t('フォルダー名を入力してください', 'Enter a folder name'), nameInput);
    nameInput.focus();
    return;
  }
  if (!editingId && !selected.length) {
    setFormError(
      error,
      t('保存するタブを1つ以上選んでください', 'Select at least one tab to save'),
    );
    choices.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus();
    return;
  }
  const isEditing = Boolean(editingId);
  const idleLabel = isEditing
    ? t('変更を保存', 'Save changes')
    : t('フォルダーを作成', 'Create folder');
  saveButton.disabled = true;
  saveButton.textContent = isEditing ? t('保存中…', 'Saving…') : t('作成中…', 'Creating…');
  try {
    if (editingId) await renameCategory(editingId, nameInput.value);
    else await saveCategory(nameInput.value, selected);
    await refreshSaved();
    dialog.close();
    announceSavedStatus(
      isEditing ? 'フォルダー名を変更しました' : 'フォルダーを保存しました',
      isEditing ? 'Folder renamed' : 'Folder saved',
    );
  } catch {
    setFormError(
      error,
      isEditing
        ? t('フォルダー名を変更できませんでした', 'Could not rename the folder')
        : t('フォルダーを保存できませんでした', 'Could not save the folder'),
    );
  } finally {
    saveButton.disabled = !isEditing && !candidateTabs.length;
    saveButton.textContent = idleLabel;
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
  if (event.isComposing || !(event.target instanceof Element)) return;

  if (event.key === 'Escape') {
    const menu = event.target.closest('details[open]');
    if (menu instanceof HTMLDetailsElement) {
      event.preventDefault();
      menu.open = false;
      menu.querySelector('summary')?.focus();
      return;
    }
    if (!dialog.open && !pageDialog.open && !confirmDialog.open && toastStack.length > 0) {
      event.preventDefault();
      dismissFileUrlToast(toastStack[0].id);
    }
    return;
  }

  const actionsDetails = event.target.closest<HTMLDetailsElement>('details.set-actions');
  if (!actionsDetails) return;

  const summary = actionsDetails.querySelector('summary');
  const items = Array.from(actionsDetails.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
  if (!items.length) return;

  if (event.target === summary) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      actionsDetails.open = true;
      items[0].focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      actionsDetails.open = true;
      items[items.length - 1].focus();
    } else if (event.key === 'Enter' || event.key === ' ') {
      if (!actionsDetails.open) {
        requestAnimationFrame(() => {
          if (actionsDetails.open) items[0]?.focus();
        });
      }
    }
    return;
  }

  if (!actionsDetails.open || !(event.target instanceof HTMLButtonElement)) return;
  const currentIndex = items.indexOf(event.target);
  if (currentIndex < 0) return;

  if (event.key === 'ArrowDown') {
    event.preventDefault();
    items[(currentIndex + 1) % items.length].focus();
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    items[(currentIndex - 1 + items.length) % items.length].focus();
  } else if (event.key === 'Home') {
    event.preventDefault();
    items[0].focus();
  } else if (event.key === 'End') {
    event.preventDefault();
    items[items.length - 1].focus();
  }
});
