import { t, quantity, setLanguage } from './language';
import { applyTheme, readTheme, themeKey } from './theme';
import { refreshFaviconContrast } from './favicon-contrast';
import { browser } from 'wxt/browser';
import {
  MAX_BULK_LINKS,
  CONFIRM_BULK_LINKS,
  getRequiredElement,
  observeDashboardLayout,
  onNextFrame,
  renderBookmarksBar,
  revealFocus,
  renderFolder,
  renderFolderPlaceholder,
  renderLegacyFolders,
  legacyLabel,
  folderName,
} from './render';
import { bindDashboard } from './dashboard';
import { bindSearchBox } from './search-box';
import { handleSearchShortcut } from './shortcuts';
import { bindSettingMenu } from './setting-menu';
import { bindToaster } from './toaster';
import { bindUrlTooltip } from './url-tooltip';
import {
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
  getDisplayLanguage,
  supportsTopSitesLimit,
  openEntry,
} from './services/browser-data';
import type { BookmarkBarItem, UnifiedEntry } from './types';

const searchInput = getRequiredElement('search-input', HTMLInputElement);
const savedSection = getRequiredElement('saved-section', HTMLElement);
const bookmarksBarEl = getRequiredElement('bookmarks-bar', HTMLElement);
const toasts = bindToaster(getRequiredElement('file-url-toaster', HTMLOListElement));
const dashboardGrid = getRequiredElement('dashboard-grid', HTMLElement);
const shell = getRequiredElement('newtab', HTMLElement);

function updatePageSpacing() {
  document.body.classList.toggle(
    'page-overflows',
    Math.round(shell.getBoundingClientRect().height) > window.innerHeight,
  );
}
const schedulePageSpacing = onNextFrame(updatePageSpacing);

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
function bindTopSitesLimit() {
  if (!supportsTopSitesLimit()) return;
  restoreTopLimit();
  topLimit.hidden = false;
  topLimit.addEventListener('change', () => {
    if (!saveDashboardSetting(topLimitKey, topLimit.value)) {
      topLimit.value = appliedTopLimit;
      return;
    }
    appliedTopLimit = topLimit.value;
    void dashboard.refreshTopSites();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === topLimitKey || event.key === null) {
      const previous = topLimit.value;
      restoreTopLimit();
      if (previous !== topLimit.value && !document.hidden) void dashboard.refreshTopSites();
    }
  });
}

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

async function openEntryAndRecover(
  entry: UnifiedEntry,
  options: { openInNewTab: boolean },
): Promise<void> {
  const result = await openEntry(entry, options);
  if (result.ok) {
    toasts.dismissFileUrls();
    return;
  }
  if (result.reason === 'file-url-blocked') {
    toasts.showFileUrls([entry.url]);
  }
  if (entry.kind === 'tab' || entry.kind === 'closed') {
    dashboard.scheduleTabsAndSessions();
  }
}

function handleOpenEntry(entry: UnifiedEntry, options: { openInNewTab: boolean }): void {
  void openEntryAndRecover(entry, options);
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

  search.handleKeydown(event);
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
function bindDashboardSwitches() {
  const resetUrlHover = bindUrlTooltip();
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
}

const showTheme = bindSettingMenu(settingsDialog, 'theme', (value) => {
  if (saveDashboardSetting(themeKey, value)) syncTheme();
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
  showTheme(readTheme());
  showPageLimit(String(pageLimit));
  showManager();
  for (const { element, ja, en } of accessibleLabels) element.setAttribute('aria-label', t(ja, en));
  for (const { element, ja, en } of localizedPlaceholders) element.placeholder = t(ja, en);
}
const showLanguage = bindSettingMenu(settingsDialog, 'ui-language', (value) => {
  // An explicit choice overrides future browser locale changes, even if it matches today.
  if (!saveDashboardSetting(languageKey, value) || value === document.documentElement.lang) return;
  applyLanguage(value);
  void refreshLegacy();
  savedStatus.textContent = '';
  toasts.redraw();
  drawSaved();
  dashboard.redraw();
  search.redraw();
});

const savedList = getRequiredElement('saved-list', HTMLElement);
const savedStatus = getRequiredElement('saved-status', HTMLElement);

let pageLimit: PageLimit = 5;
let limitRequest = 0;
// A second choice can restore the displayed limit while the first write is pending.
let pendingLimit: Promise<void> | undefined;
// Forward Tab from the last menu wraps to the first control in the dialog.
const showPageLimit = bindSettingMenu(settingsDialog, 'saved-limit', chooseLimit, closeSettings);
function chooseLimit(value: string) {
  const limit = Number(value);
  if (limit !== 3 && limit !== 5 && limit !== 10) return;
  if (!pendingLimit && limit === pageLimit) return;
  const write = persistLimit(limit)
    .catch(settingsFailed)
    .finally(() => {
      if (pendingLimit === write) pendingLimit = undefined;
    });
  pendingLimit = write;
}

async function persistLimit(limit: PageLimit) {
  if (pendingLimit) await pendingLimit;
  const request = ++limitRequest;
  await savePageLimit(limit);
  // Extension storage may already have notified us. Local storage skips this tab.
  if (request === limitRequest) applyLimit(limit);
}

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

function bindPageLimitSync() {
  onPageLimitChanged(() => void refreshLimit());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshLimit();
  });
  void refreshLimit();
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
    toasts.showStatus(messageJa, messageEn, options.tone);
  }
}

async function openSavedEntry(entry: UnifiedEntry, options: { openInNewTab: boolean }) {
  const result = await openEntry(entry, options);
  if (result.ok) {
    toasts.dismissFileUrls();
    return;
  }
  if (result.reason === 'file-url-blocked') {
    toasts.showFileUrls([entry.url]);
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
    if (blocked.size) toasts.showFileUrls([...blocked]);
    else if (!failed) toasts.dismissFileUrls();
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
function bindBookmarkManager() {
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
const cards = new Map<string, CardState>();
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

// Localize the static template before any browser data can render.
function start() {
  applyLanguage(localStorage.getItem(languageKey));
  syncTheme();
  bindDashboardSwitches();
  bindTopSitesLimit();
  bindBookmarkManager();
  bindPageLimitSync();
  observeDashboardLayout(dashboardGrid);
  new ResizeObserver(schedulePageSpacing).observe(shell);
  window.addEventListener('resize', schedulePageSpacing);
  for (const list of dashboardGrid.querySelectorAll<HTMLElement>('.item-list')) watchList(list);
  registerBrowserListeners();
  refreshAll();
  void refreshLegacy();
}

start();
