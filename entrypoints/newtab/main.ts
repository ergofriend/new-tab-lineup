import { t, quantity, setLanguage } from './language';
import { applyTheme, readTheme, themeKey } from './theme';
import { refreshFaviconContrast } from './favicon-contrast';
import { browser } from 'wxt/browser';
import {
  cancelActiveToastSwipe,
  MAX_BULK_LINKS,
  CONFIRM_BULK_LINKS,
  getRequiredElement,
  getSearchOptionId,
  markToastRemoving,
  observeDashboardLayout,
  onNextFrame,
  renderBookmarksBar,
  renderToastStack,
  renderUrlTooltip,
  renderFolder,
  renderFolderPlaceholder,
  renderLegacyFolders,
  legacyLabel,
  folderName,
  renderEntryList,
  updateActiveSearchResult,
  type FileUrlToastItem,
  type StatusToastItem,
  type ToastItem,
} from './render';
import { buildUnifiedSearchResults, getEntryIdentity } from './search';
import { handleSearchShortcut } from './shortcuts';
import {
  createToastTimer,
  TOAST_AUTO_DISMISS_MS,
  TOAST_COPIED_DISMISS_MS,
  TOAST_EXIT_MS,
  TOAST_STATUS_DISMISS_MS,
  upsertToastStack,
  type ToastPauseReason,
  type ToastTimer,
} from './toast-timer';
import {
  closeTab,
  loadLegacyFolders,
  deleteLegacyFolder,
  type LegacyFolder,
  loadPageLimit,
  onPageLimitChanged,
  bookmarkShortcut,
  isFolder,
  type BookmarkFolder,
  type PageLimit,
  savePageLimit,
  fetchBookmarks,
  fetchClosedTabs,
  fetchTopSites,
  fetchOpenTabs,
  getDisplayLanguage,
  supportsTopSitesLimit,
  loadDashboardSnapshot,
  openEntry,
  searchHistory,
} from './services/browser-data';
import type {
  BookmarkEntry,
  BookmarkBarItem,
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

function urlTooltipOwner(node: EventTarget | null) {
  if (!(node instanceof Element) || node.closest('button')) return null;
  return node.closest<HTMLElement>('[aria-description]');
}

function urlLineFits(owner: HTMLElement) {
  // Compare the rendered address with its own box, not with the full URL or title.
  const line = owner.querySelector<HTMLElement>('.item-url');
  return !!line && line.clientWidth > 0 && line.scrollWidth <= line.clientWidth;
}

function bindUrlTooltip() {
  const tooltip = getRequiredElement('url-tooltip', HTMLDivElement);
  let target: HTMLElement | null = null;
  let pointerTarget: HTMLElement | null = null;
  let timer: number | undefined;
  let focusFrame = 0;
  let instantUntil = 0;
  let ignoreMouseUntil = 0;
  let address: string | null = null;
  let keyboardPreview = false;
  let pointerWidth = 0;
  const lineSize = new ResizeObserver(([entry]) => {
    if (entry && entry.target.clientWidth !== pointerWidth) leaveRow();
  });

  function leaveRow() {
    lineSize.disconnect();
    if (pointerTarget && target === pointerTarget) dismiss();
    pointerTarget = null;
  }

  const changes = new MutationObserver(() => {
    if (
      target &&
      (!target.isConnected ||
        !target.getClientRects().length ||
        target.getAttribute('aria-description') !== address ||
        (!keyboardPreview && urlLineFits(target)))
    )
      dismiss();
  });

  function dismiss() {
    window.clearTimeout(timer);
    cancelAnimationFrame(focusFrame);
    focusFrame = 0;
    changes.disconnect();
    target = null;
    if (!tooltip.hidden) {
      instantUntil = performance.now() + 300;
      tooltip.hidden = true;
      tooltip.textContent = '';
    }
  }

  function show(next: HTMLElement, keyboard: boolean) {
    dismiss();
    if (!keyboard && urlLineFits(next)) return;
    keyboardPreview = keyboard;
    target = next;
    address = next.getAttribute('aria-description');
    changes.observe(document.body, {
      childList: true,
      subtree: true,
      attributeFilter: ['hidden', 'aria-description', 'class'],
    });
    const open = () => {
      if (!next.isConnected || !next.getClientRects().length || (!keyboard && urlLineFits(next)))
        return dismiss();
      renderUrlTooltip(tooltip, next);
    };
    // Tab can scroll the focused row into view before the next paint.
    if (keyboard) {
      focusFrame = requestAnimationFrame(() => {
        focusFrame = 0;
        open();
      });
    } else if (performance.now() < instantUntil) open();
    else timer = window.setTimeout(open, 500);
  }

  document.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || event.buttons || performance.now() < ignoreMouseUntil)
      return;
    const next = urlTooltipOwner(event.target);
    if (next === pointerTarget) return;
    leaveRow();
    pointerTarget = next;
    const line = next?.querySelector<HTMLElement>('.item-url');
    if (line && line.clientWidth > 0) {
      pointerWidth = line.clientWidth;
      lineSize.observe(line);
    }
    if (next && next !== target) show(next, false);
  });
  document.addEventListener('pointerout', (event) => {
    if (!pointerTarget || urlTooltipOwner(event.relatedTarget) === pointerTarget) return;
    leaveRow();
  });
  document.addEventListener('pointerup', (event) => {
    if (event.pointerType === 'touch') ignoreMouseUntil = performance.now() + 50;
  });
  document.addEventListener('focusin', (event) => {
    const next = urlTooltipOwner(event.target);
    if (next && next.matches(':focus-visible')) show(next, true);
    else dismiss();
  });
  document.addEventListener('focusout', dismiss);
  document.addEventListener(
    'keydown',
    (event) => {
      if (!target || event.isComposing) return;
      if (event.key === 'Escape') {
        if (!tooltip.hidden) {
          event.preventDefault();
          event.stopPropagation();
        }
        dismiss();
      } else if (
        !tooltip.hidden &&
        tooltip.scrollHeight > tooltip.clientHeight &&
        (event.key === 'PageDown' || event.key === 'PageUp')
      ) {
        event.preventDefault();
        tooltip.scrollTop += (event.key === 'PageDown' ? 1 : -1) * (tooltip.clientHeight - 20);
      }
    },
    true,
  );
  document.addEventListener(
    'scroll',
    (event) => {
      if (event.target !== tooltip && !focusFrame) dismiss();
    },
    true,
  );
  document.addEventListener('pointerdown', dismiss, true);
  document.addEventListener('visibilitychange', dismiss);
  window.addEventListener('blur', dismiss);
  window.addEventListener('resize', () => {
    leaveRow();
    dismiss();
  });
  return () => {
    if (pointerTarget?.querySelector('.item-url')) leaveRow();
  };
}
const resetUrlHover = bindUrlTooltip();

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

// Read every dirty list before changing card backgrounds. A row batch can
// change the scroll range without resizing the visible part of the list.
const dirtyLists = new Set<Element>();
function flushShadows() {
  const updates = Array.from(dirtyLists, (list) => {
    const top = list.scrollTop;
    return {
      card: list.closest<HTMLElement>('.panel, .saved-folder'),
      top,
      bottom: list.scrollHeight - list.clientHeight - top,
    };
  });
  dirtyLists.clear();
  for (const { card, top, bottom } of updates) {
    if (!card) continue;
    setShadow(card, '--top-strength', top);
    setShadow(card, '--bottom-strength', bottom);
  }
}
function setShadow(card: HTMLElement, property: string, distance: number) {
  // Firefox can leave a subpixel remainder at either limit.
  const value = distance <= 1 ? '0' : String(Math.min(1, distance / 24));
  if (card.style.getPropertyValue(property) !== value) card.style.setProperty(property, value);
}
const scheduleShadows = onNextFrame(flushShadows);
const listSizes = new ResizeObserver((entries) => {
  for (const { target } of entries) dirtyLists.add(target);
  flushShadows();
});

function watchList(list: HTMLElement) {
  const refresh = () => {
    dirtyLists.add(list);
    scheduleShadows();
  };
  listSizes.observe(list);
  new MutationObserver(refresh).observe(list, { childList: true });
  list.addEventListener('scroll', refresh, { passive: true });
}
for (const list of [openTabsList, closedTabsList, topSitesList]) watchList(list);

const openTabsCount = getRequiredElement('open-tabs-count', HTMLElement);
const closedTabsCount = getRequiredElement('closed-tabs-count', HTMLElement);
const topSitesCount = getRequiredElement('top-sites-count', HTMLElement);

function readDashboardSetting(key: string, current: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return current;
  }
}
function saveDashboardSetting(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    settingsFailed();
    return false;
  }
}

const topLimit = getRequiredElement('top-sites-limit', HTMLSelectElement);
const topLimitKey = 'clean-new-tab:top-sites-limit';
let appliedTopLimit = topLimit.value;
function restoreTopLimit() {
  const stored = readDashboardSetting(topLimitKey, appliedTopLimit);
  appliedTopLimit = Array.from(topLimit.options).some((option) => option.value === stored)
    ? String(stored)
    : '12';
  topLimit.value = appliedTopLimit;
}
if (supportsTopSitesLimit()) {
  restoreTopLimit();
  topLimit.hidden = false;
  topLimit.addEventListener('change', () => {
    if (!saveDashboardSetting(topLimitKey, topLimit.value)) {
      topLimit.value = appliedTopLimit;
      return;
    }
    appliedTopLimit = topLimit.value;
    void refreshTopSites();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === topLimitKey || event.key === null) {
      const previous = topLimit.value;
      restoreTopLimit();
      if (previous !== topLimit.value && !document.hidden) void refreshTopSites();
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
let lastHistory: readonly HistoryEntry[] = [];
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
  });
  syncToasterExpanded();
}

function showFileUrlNotice(urls: readonly string[]): void {
  if (!urls.length) return;
  showToast({
    kind: 'file-url',
    key: urls.join('\n'),
    urls: [...urls],
    copied: false,
    copyFailed: false,
  });
}

function showToast(item: Omit<FileUrlToastItem, 'id'> | Omit<StatusToastItem, 'id'>) {
  let toast = toastStack.find((entry) => entry.key === item.key);
  if (toast) {
    Object.assign(toast, item);
  } else {
    const id = item.kind + '-toast-' + String(++toastSeq);
    const timer = createToastTimer(() => dismissFileUrlToast(id), toastPauseReasons);
    toast = { ...item, id, timer };
  }

  const { items, evicted } = upsertToastStack(toastStack, toast);
  toastStack = items;
  for (const old of evicted) {
    old.timer.stop();
    removeToastElement(old.id);
  }
  toast.timer.start(
    item.kind === 'status' && item.tone !== 'error'
      ? TOAST_STATUS_DISMISS_MS
      : TOAST_AUTO_DISMISS_MS,
  );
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
// Escape can cancel a swipe while the pointer is still down.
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

  renderTopSites();
}

function renderTopSites() {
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
  lastHistory = historyEntries;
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
  lastHistory = [];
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
  if (seq !== searchSeq || trimmed !== searchInput.value.trim()) return;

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
  invalidateBulk();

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
    if (request === bookmarkRequest) {
      unavailable = true;
      invalidateBulk();
      if (!roots.length) drawSaved();
      syncFolderActions();
    }
    return;
  }
  if (request !== bookmarkRequest) return;
  unavailable = false;
  roots = result.folders;
  drawSaved();
  syncFolderActions();
  allBookmarks = result.allBookmarks;
  renderBookmarksBar(bookmarksBarEl, result.bookmarksBar, handleOpenEntry);
  refreshActiveSearchIfNeeded();
}
let topSitesRequest = 0;
async function refreshTopSites() {
  const request = ++topSitesRequest;
  const sites = await fetchTopSites(Number(topLimit.value)).catch(() => []);
  if (request !== topSitesRequest) return;
  topSites = sites;
  renderTopSites();
}

let dashboardRequest = 0;
async function refreshAll(): Promise<void> {
  const request = ++dashboardRequest;
  const sitesRequest = ++topSitesRequest;
  void refreshBookmarks();
  const snapshot = await loadDashboardSnapshot(Number(topLimit.value));
  if (request !== dashboardRequest) return;
  openTabs = snapshot.openTabs;
  closedTabs = snapshot.closedTabs;
  if (sitesRequest === topSitesRequest) topSites = snapshot.topSites;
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

  browser.bookmarks?.onCreated.addListener(scheduleBookmarksRefresh);
  browser.bookmarks?.onRemoved.addListener(scheduleBookmarksRefresh);
  browser.bookmarks?.onChanged.addListener(scheduleBookmarksRefresh);
  browser.bookmarks?.onMoved.addListener(scheduleBookmarksRefresh);

  browser.bookmarks?.onChildrenReordered?.addListener(scheduleBookmarksRefresh);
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
  if (document.querySelector('dialog[open]')) return;
  if (
    handleSearchShortcut(event, {
      searchInput,
      activeElement: document.activeElement,
      isDialogOpen: settingsDialog.open,
    })
  ) {
    return;
  }

  if (event.isComposing || event.keyCode === 229) return;

  const inSaved = event.target instanceof Element && savedSection.contains(event.target);
  if (event.key === 'Escape') {
    if (cancelActiveToastSwipe(toasterEl)) {
      event.preventDefault();
      return;
    }

    const toastFocused = toastStack.length > 0 && toasterEl.contains(document.activeElement);
    if (searchInput.value && !inSaved && !toastFocused) {
      event.preventDefault();
      searchInput.value = '';
      clearSearchState();
      return;
    }

    if (toastStack.length > 0) {
      event.preventDefault();
      dismissFileUrlToast(toastStack[0].id);
      return;
    }
  }

  if (inSaved) {
    if (event.key === 'ArrowLeft' || event.key === 'Escape') {
      const back = event.target
        .closest('.saved-folder')
        ?.querySelector<HTMLButtonElement>('.folder-back');
      if (back) {
        event.preventDefault();
        back.click();
      }
    }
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
  if (!settingsDialog.open && document.activeElement === document.body) openSettings.focus();
});

function bindDashboardSwitch(id: string, apply: (enabled: boolean) => void) {
  const control = getRequiredElement(id, HTMLInputElement);
  const key = 'clean-new-tab:' + id;
  let enabled = control.defaultChecked;
  function restore() {
    const stored = readDashboardSetting(key, String(enabled));
    enabled = stored === null ? control.defaultChecked : stored === 'true';
    control.checked = enabled;
    apply(enabled);
  }
  restore();
  control.addEventListener('change', () => {
    if (!saveDashboardSetting(key, String(control.checked))) {
      control.checked = enabled;
      return;
    }
    enabled = control.checked;
    apply(enabled);
  });
  window.addEventListener('storage', (event) => {
    if (event.key === key || event.key === null) restore();
  });
}
const openTabsPanel = getRequiredElement('open-tabs-panel', HTMLElement);
bindDashboardSwitch('show-urls', (enabled) => {
  resetUrlHover();
  document.documentElement.classList.toggle('show-urls', enabled);
});
bindDashboardSwitch('show-open-tabs', (enabled) => {
  openTabsPanel.hidden = !enabled;
});
bindDashboardSwitch('card-scroll', (enabled) => {
  dashboardGrid.classList.toggle('expand-cards', !enabled);
});

const languageKey = 'clean-new-tab:language';
const showTheme = bindSettingMenu('theme', async (value) => {
  localStorage.setItem(themeKey, value);
  syncTheme();
});
function syncTheme() {
  const preference = readTheme();
  showTheme(preference);
  applyTheme(preference);
  refreshFaviconContrast();
}
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (readTheme() === 'system') syncTheme();
});
window.addEventListener('storage', (event) => {
  if (event.key === themeKey || event.key === null) syncTheme();
});
syncTheme();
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
  showTheme(readTheme());
  for (const { element, ja, en } of accessibleLabels) element.setAttribute('aria-label', t(ja, en));
  for (const { element, ja, en } of localizedPlaceholders) element.placeholder = t(ja, en);
}
const showLanguage = bindSettingMenu('ui-language', async (value) => {
  // An explicit choice overrides future browser locale changes, even if it matches today.
  localStorage.setItem(languageKey, value);
  if (value === document.documentElement.lang) return;
  applyLanguage(value);
  void refreshLegacy();
  savedStatus.textContent = '';
  drawFileUrlToasts();
  drawSaved();
  renderDashboard();
  if (lastSearchQuery && lastSearchQuery === searchInput.value.trim()) {
    applySearchResults(lastSearchQuery, lastHistory, true);
  }
});
applyLanguage(localStorage.getItem(languageKey));
registerBrowserListeners();
void refreshAll();

const savedSection = getRequiredElement('saved-section', HTMLElement);
const savedList = getRequiredElement('saved-list', HTMLElement);

const savedStatus = getRequiredElement('saved-status', HTMLElement);

function bindSettingMenu(id: string, save: (value: string) => Promise<void>) {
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
      // Each setting selects its committed value when it is applied.
      void save(item.value).catch(settingsFailed);
    });
  return select;
}
// A second choice can restore the displayed limit while the first write is pending.
let pendingLimit: Promise<void> | undefined;
const showPageLimit = bindSettingMenu('saved-limit', async (value) => {
  const limit = Number(value);
  if (limit !== 3 && limit !== 5 && limit !== 10) return;
  if (!pendingLimit && limit === pageLimit) return;
  const settled = persistLimit(limit).catch(settingsFailed);
  pendingLimit = settled;
  await settled;
  if (pendingLimit === settled) pendingLimit = undefined;
});
async function persistLimit(limit: PageLimit) {
  if (pendingLimit) await pendingLimit;
  const request = ++limitRequest;
  await savePageLimit(limit);
  // Extension storage may already have notified us. Local storage skips this tab.
  if (request === limitRequest) applyLimit(limit);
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

function announceSavedStatus(
  messageJa: string,
  messageEn: string,
  options: { tone?: 'default' | 'error'; toast?: boolean } = {},
): void {
  savedStatus.textContent = options.toast === false ? t(messageJa, messageEn) : '';
  if (options.toast !== false) {
    const tone = options.tone ?? 'default';
    showToast({ kind: 'status', key: `status:${tone}:${messageEn}`, messageJa, messageEn, tone });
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

const bulkDialog = getRequiredElement('bulk-dialog', HTMLDialogElement);
const pathDialog = getRequiredElement('path-dialog', HTMLDialogElement);
const progress = getRequiredElement('bulk-progress', HTMLElement);
const progressText = getRequiredElement('bulk-count', HTMLElement);
const warning = getRequiredElement('bookmark-warning', HTMLElement);
const retry = getRequiredElement('retry-bookmarks', HTMLButtonElement);
const stopBulk = getRequiredElement('stop-bulk', HTMLButtonElement);
attachBackdropDismiss(bulkDialog);
attachBackdropDismiss(pathDialog);

interface BulkJob {
  rootId: string;
  stopped: boolean;
  changed: boolean;
}
let bulkJob: BulkJob | undefined;
const batchSize = 5;

function syncFolderActions() {
  warning.hidden = !unavailable;
  for (const button of savedList.querySelectorAll<HTMLButtonElement>('.open-all-btn')) {
    button.disabled = unavailable || button.dataset.empty === 'true';
    button.setAttribute('aria-disabled', String(button.disabled || !!bulkJob));
  }
}

retry.addEventListener('click', () => void retryBookmarks());
async function retryBookmarks() {
  if (retry.disabled) return;
  retry.disabled = true;
  try {
    await refreshBookmarks();
  } finally {
    retry.disabled = false;
    if (unavailable) retry.focus();
    else
      (savedList.querySelector<HTMLElement>('.category-title') ?? searchInput).focus({
        preventScroll: true,
      });
  }
}
function invalidateBulk() {
  if (!bulkJob) return;
  bulkJob.stopped = true;
  bulkJob.changed = true;
  if (bulkDialog.open) bulkDialog.close('cancel');
}
stopBulk.addEventListener('click', () => {
  if (bulkJob) bulkJob.stopped = true;
  stopBulk.disabled = true;
});

function confirmBulk(path: string, total: number, count: number) {
  const description = getRequiredElement('bulk-description', HTMLElement);
  description.textContent =
    total > count
      ? t(
          '「' +
            path +
            '」直下のリンク全' +
            total +
            '件のうち、先頭の1〜' +
            count +
            '件だけを開きます。残りは開きません。',
          'Only links 1–' +
            count +
            ' of ' +
            total +
            ' directly in “' +
            path +
            '” will open. The rest will stay closed.',
        )
      : t(
          '「' + path + '」直下のリンク' + count + '件を開きます。子フォルダーは含みません。',
          'Open all ' + count + ' links directly in “' + path + '”, excluding subfolders.',
        );
  getRequiredElement('confirm-bulk', HTMLButtonElement).textContent = t(
    count + '件を開く',
    'Open ' + count + ' links',
  );
  bulkDialog.returnValue = 'cancel';
  const answer = new Promise<boolean>((resolve) =>
    bulkDialog.addEventListener('close', () => resolve(bulkDialog.returnValue === 'open'), {
      once: true,
    }),
  );
  bulkDialog.showModal();
  getRequiredElement('cancel-bulk', HTMLButtonElement).focus();
  return answer;
}

async function openFolderLinks(rootId: string, path: string, links: BookmarkBarItem[]) {
  if (bulkJob || unavailable || !links.length) return;
  const job: BulkJob = { rootId, stopped: false, changed: false };
  bulkJob = job;
  syncFolderActions();
  const selected = links.slice(0, MAX_BULK_LINKS);
  let opened = 0,
    failed = 0;
  const blocked = new Set<string>();
  try {
    if (
      links.length >= CONFIRM_BULK_LINKS &&
      !(await confirmBulk(path, links.length, selected.length))
    ) {
      if (job.changed)
        announceSavedStatus(
          'ブックマークが更新されたため、操作を中止しました',
          'Bookmarks changed. Opening canceled.',
        );
      return;
    }
    progress.hidden = selected.length <= batchSize;
    stopBulk.disabled = false;
    // Only issue the next group once all previous requests have settled.
    for (let i = 0; i < selected.length && !job.stopped; i += batchSize) {
      progressText.textContent =
        t('リンクを開いています', 'Opening links') + ' · ' + i + ' / ' + selected.length;
      // oxlint-disable-next-line no-await-in-loop -- bound concurrent browser requests
      await Promise.all(
        selected.slice(i, i + batchSize).map(async (link) => {
          const result = await openEntry({ kind: 'bookmark', ...link }, { openInNewTab: true });
          if (result.ok) opened++;
          else {
            failed++;
            if (result.reason === 'file-url-blocked') blocked.add(link.url);
          }
        }),
      );
      if (i + batchSize < selected.length && !job.stopped) {
        // oxlint-disable-next-line no-await-in-loop -- allow cancellation between groups
        await new Promise<void>((resolve) => window.setTimeout(resolve, 80));
      }
    }
    if (blocked.size) showFileUrlNotice([...blocked]);
    else if (!failed) dismissAllFileUrlToasts();
    const skipped = selected.length - opened - failed;
    if (skipped || failed) {
      announceSavedStatus(
        '開いたリンク ' + opened + '件、失敗 ' + failed + '件、未実行 ' + skipped + '件',
        'Opened ' + opened + ' · Failed ' + failed + ' · Skipped ' + skipped,
        { tone: failed ? 'error' : 'default' },
      );
    } else
      announceSavedStatus(
        opened + '件のタブを開きました',
        'Opened ' + quantity(opened, '件', 'tab'),
      );
  } finally {
    const restore = progress.contains(document.activeElement);
    progress.hidden = true;
    bulkJob = undefined;
    syncFolderActions();
    if (restore) document.getElementById('heading-' + rootId)?.focus({ preventScroll: true });
  }
}

function settingsFailed() {
  announceSavedStatus('表示設定を保存できませんでした', 'Could not save view settings', {
    tone: 'error',
  });
}

const manage = getRequiredElement('manage-bookmarks', HTMLButtonElement);
const shortcut = getRequiredElement('bookmark-shortcut', HTMLElement);
let keys = '';
function showManager() {
  if (!import.meta.env.FIREFOX) return;
  manage.hidden = true;
  shortcut.hidden = false;
  shortcut.textContent = t('ブックマークを管理', 'Manage bookmarks') + ' · ' + keys;
}
if (import.meta.env.FIREFOX) {
  void bookmarkShortcut().then((value) => {
    keys = value;
    return showManager();
  });
} else {
  manage.addEventListener(
    'click',
    () =>
      void openSavedEntry(
        { kind: 'bookmark', title: manage.textContent ?? '', url: 'chrome://bookmarks/' },
        { openInNewTab: false },
      ),
  );
}

interface Level {
  folder: BookmarkFolder;
  scroll: number;
}
interface CardState {
  source: string;
  levels: Level[];
  rendered?: string;
}
let roots: Awaited<ReturnType<typeof fetchBookmarks>>['folders'] = [];
let unavailable = false;
let pageLimit: PageLimit = 5;
const cards = new Map<string, CardState>();
let limitRequest = 0;
function applyLimit(value: PageLimit) {
  pageLimit = value;
  savedList.style.setProperty('--visible-rows', String(value));
  showPageLimit(String(value));
}

async function refreshLimit() {
  const request = ++limitRequest;
  try {
    const value = await loadPageLimit();
    if (request === limitRequest) applyLimit(value);
  } catch {
    showPageLimit(String(pageLimit));
  }
}

function revealFocus(target: HTMLElement) {
  target.focus({ preventScroll: true });
  const reveal = () => {
    if (document.activeElement !== target) return;
    const bounds = target.getBoundingClientRect();
    const list = target.closest('.saved-members')?.getBoundingClientRect();
    if (
      bounds.top < Math.max(0, list?.top ?? 0) ||
      bounds.bottom > Math.min(innerHeight, list?.bottom ?? innerHeight)
    )
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  reveal();
  requestAnimationFrame(() => requestAnimationFrame(reveal));
}

function restoreCardFocus(card: HTMLElement, targetId: string) {
  const target = document.getElementById(targetId);
  const fallback = card.querySelector<HTMLElement>('.category-title');
  if (target && !target.hidden && card.contains(target)) revealFocus(target);
  else if (fallback) {
    revealFocus(fallback);
    if (card.querySelector('[aria-busy="true"]')) fallback.dataset.pendingFocus = targetId;
  }
}

// Compare just the visible level. Descendants are resolved from the latest tree on entry.
function cardSignature(state: CardState) {
  const current = state.levels[state.levels.length - 1];
  return JSON.stringify([
    document.documentElement.lang,
    state.source,
    state.levels.map((level) => [level.folder.id, level.folder.title]),
    current.folder.children.map((node) => [node.id, node.title, node.url, isFolder(node)]),
  ]);
}

function drawCard(card: HTMLElement, state: CardState, signature = cardSignature(state)) {
  state.rendered = signature;
  const id = card.dataset.folderId!;
  const levels = state.levels;
  const current = levels[levels.length - 1];
  const members = () => card.querySelector('ul')!;
  function redraw(focusId: string) {
    drawCard(card, state);
    restoreCardFocus(card, focusId);
  }
  const previous = card.querySelector('ul');
  if (previous) listSizes.unobserve(previous);
  renderFolder(card, current.folder, {
    path: [state.source, ...levels.map((level) => folderName(level.folder))]
      .filter((part) => part?.trim())
      .join(' / '),
    nested: levels.length > 1,
    enter(child) {
      const folder = current.folder.children.find((node) => node.id === child.id);
      if (!folder || !isFolder(folder)) return;
      current.scroll = members().scrollTop;
      levels.push({ folder, scroll: 0 });
      redraw('back-' + id);
    },
    back() {
      levels.pop();
      redraw('child-' + current.folder.id);
    },
    open: (entry, options) => void openSavedEntry(entry, options),
    onRowsReady() {
      const fallback = card.querySelector<HTMLElement>('.category-title');
      if (current.scroll && members().scrollTop === 0) members().scrollTop = current.scroll;
      if (fallback?.dataset.pendingFocus && document.activeElement === fallback) {
        const targetId = fallback.dataset.pendingFocus;
        delete fallback.dataset.pendingFocus;
        restoreCardFocus(card, targetId);
      }
    },
    busy: !!bulkJob,
    unavailable,
    showPath(path) {
      getRequiredElement('path-content', HTMLElement).textContent = path;
      pathDialog.showModal();
    },
    openAll: (links, path) => void openFolderLinks(id, path, links),
  });
  if (!members().hasAttribute('aria-busy')) members().scrollTop = current.scroll;
  watchList(members());
}

function drawSaved() {
  showManager();
  showPageLimit(String(pageLimit));
  getRequiredElement('saved-count', HTMLElement).textContent = quantity(
    roots.length,
    '件',
    'folder',
  );
  const focus = savedList.contains(document.activeElement) ? document.activeElement : null;
  const focusRoot = focus?.closest<HTMLElement>('.saved-folder')?.dataset.folderId;
  const nextCards: HTMLElement[] = [];
  const live = new Set(roots.map(({ folder }) => folder.id));
  if (bulkJob && !live.has(bulkJob.rootId)) invalidateBulk();
  for (const id of cards.keys()) {
    if (live.has(id)) continue;
    const removed = document.getElementById('members-' + id);
    if (removed) listSizes.unobserve(removed);
    cards.delete(id);
  }
  for (const { folder, source } of roots) {
    const state: CardState = cards.get(folder.id) ?? {
      source,
      levels: [{ folder, scroll: 0 }],
    };
    state.source = source;
    const old = document.getElementById('members-' + folder.id);
    if (old && !old.hasAttribute('aria-busy'))
      state.levels[state.levels.length - 1].scroll = old.scrollTop;
    state.levels[0].folder = folder;
    // Resolve the path against the latest tree. A moved or removed child returns us to its parent.
    for (let i = 1; i < state.levels.length; i++) {
      const next = state.levels[i - 1].folder.children.find(
        (node) => node.id === state.levels[i].folder.id,
      );
      if (!next || !isFolder(next)) {
        state.levels.length = i;
        break;
      }
      state.levels[i].folder = next;
    }
    cards.set(folder.id, state);

    const card = old?.closest<HTMLElement>('.saved-folder') ?? document.createElement('div');
    const signature = cardSignature(state);
    if (signature !== state.rendered) {
      if (bulkJob?.rootId === folder.id) invalidateBulk();
      card.className = 'saved-folder';
      card.dataset.folderId = folder.id;
      card.setAttribute('role', 'group');
      drawCard(card, state, signature);
    }
    nextCards.push(card);
  }
  const reorder =
    !roots.length ||
    nextCards.length !== savedList.childElementCount ||
    nextCards.some((el, index) => savedList.children[index] !== el);
  if (reorder) {
    const fragment = document.createDocumentFragment();
    fragment.append(...nextCards);
    if (!roots.length) fragment.append(renderFolderPlaceholder(unavailable));
    savedList.replaceChildren(fragment);
    for (const [id, state] of cards) {
      const members = document.getElementById('members-' + id);
      const scroll = state.levels[state.levels.length - 1].scroll;
      if (scroll && members && !members.hasAttribute('aria-busy')) members.scrollTop = scroll;
    }
  }
  if (focus && (reorder || !focus.isConnected)) {
    const card = document
      .getElementById('heading-' + focusRoot)
      ?.closest<HTMLElement>('.saved-folder');
    if (card) restoreCardFocus(card, focus.id);
    else revealFocus(savedList.querySelector<HTMLElement>('.category-title') ?? searchInput);
  }
}

onPageLimitChanged(() => void refreshLimit());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void refreshLimit();
});
void refreshLimit();

const legacyNotice = getRequiredElement('legacy-notice', HTMLElement);

const legacyList = getRequiredElement('legacy-list', HTMLElement);
const legacyDialog = getRequiredElement('legacy-dialog', HTMLDialogElement);
attachBackdropDismiss(legacyDialog);
let legacyRequest = 0;
let deleting = false;
let pendingLegacy: { folder: LegacyFolder; index: number } | undefined;

async function refreshLegacy() {
  const request = ++legacyRequest;
  const { folders, failed } = await loadLegacyFolders();
  if (request !== legacyRequest) return;
  if (failed)
    announceSavedStatus(
      '一部の旧フォルダーを読み込めませんでした。再読み込みしてください。',
      'Some saved folders could not be loaded. Reload to retry.',
      { tone: 'error' },
    );
  legacyNotice.hidden = folders.length === 0;
  getRequiredElement('legacy-count', HTMLElement).textContent = String(folders.length);
  renderLegacyFolders(legacyList, folders, confirmLegacy);
}

function confirmLegacy(folder: LegacyFolder, index: number) {
  if (deleting || pendingLegacy) return;
  pendingLegacy = { folder, index };
  const { name, detail } = legacyLabel(folder, index);
  getRequiredElement('legacy-description', HTMLElement).textContent =
    t(
      '「' +
        name +
        '」（' +
        detail +
        '）とその中身だけをこの端末から完全に削除します。ブラウザのブックマークには影響しません。元に戻せません。',
      'Only “' +
        name +
        '” (' +
        detail +
        ') and its contents will be permanently deleted from this device. Browser bookmarks are unaffected. This cannot be undone.',
    ) +
    (folder.incomplete
      ? t(' 読み取れないデータも削除されます。', ' Unreadable data will also be deleted.')
      : '');
  legacyDialog.returnValue = 'cancel';
  legacyDialog.showModal();
  getRequiredElement('cancel-legacy', HTMLButtonElement).focus();
}
legacyDialog.addEventListener('close', () => void finishLegacyDelete());
async function finishLegacyDelete() {
  const target = pendingLegacy;
  pendingLegacy = undefined;
  if (!target || legacyDialog.returnValue !== 'delete') return;
  deleting = true;
  try {
    await deleteLegacyFolder(target.folder);
    announceSavedStatus('旧フォルダーを削除しました', 'Saved folder deleted');
  } catch {
    announceSavedStatus(
      '削除できませんでした。内容を確認してから再試行してください。',
      'Could not delete the folder. Check its contents and try again.',
      { tone: 'error' },
    );
  } finally {
    deleting = false;
    const restore =
      legacyList.contains(document.activeElement) || document.activeElement === document.body;
    await refreshLegacy();
    if (restore && document.activeElement === document.body) {
      const rows = legacyList.querySelectorAll<HTMLElement>('summary');
      (
        rows[Math.min(target.index, rows.length - 1)] ??
        (manage.hidden ? getRequiredElement('open-settings', HTMLButtonElement) : manage)
      ).focus();
    }
  }
}
void refreshLegacy();
window.addEventListener('storage', (event) => {
  if (event.key === null || event.key.startsWith('clean-new-tab:saved-category:'))
    void refreshLegacy();
});
browser.storage?.onChanged?.addListener((changes, area) => {
  if (
    !deleting &&
    area === 'local' &&
    Object.keys(changes).some((key) => key.startsWith('saved-category:'))
  )
    void refreshLegacy();
});
