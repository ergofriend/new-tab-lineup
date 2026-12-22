import { browser } from 'wxt/browser';
import { getLanguage, t } from './language';
import {
  getRequiredElement,
  isInView,
  renderEntryList,
  revealFocus,
  type RowRenderOptions,
} from './render';
import { debounce } from './scheduling';
import { findEntryIndex, type SearchSources } from './search';
import { closeTab, fetchClosedTabs, fetchOpenTabs, fetchTopSites } from './services/browser-data';
import type { ClosedTabEntry, OpenTabEntry, TopSiteEntry } from './types';

interface DashboardOptions {
  grid: HTMLElement;
  searchInput: HTMLInputElement;
  topLimit: HTMLSelectElement;
  onOpen: RowRenderOptions['onOpen'];
  onTabsChanged: (tabs: Pick<SearchSources, 'openTabs' | 'closedTabs'>) => void;
}

type DashboardEntry = OpenTabEntry | ClosedTabEntry | TopSiteEntry;

export function bindDashboard({
  grid,
  searchInput,
  topLimit,
  onOpen,
  onTabsChanged,
}: DashboardOptions) {
  let nextRequest = 0;

  function createPanel<T extends DashboardEntry>(id: string, ja: string, en: string) {
    const list = getRequiredElement(id + '-list', HTMLUListElement);
    const count = getRequiredElement(id + '-count', HTMLElement);
    let displayed: { readonly entries: readonly T[]; readonly lastSuccess: number } | undefined;

    function redraw() {
      // Changing the language while the first read is pending is not an error.
      if (!displayed) return;
      const { entries, lastSuccess } = displayed;
      // The user may have moved focus while the browser was reading the list.
      const focused = list.contains(document.activeElement) ? document.activeElement : null;
      const row = focused?.closest('li');
      const index = row ? Array.from(list.children).indexOf(row) : -1;
      // Respect a user who has already scrolled away from the focused item.
      const keepVisible = focused?.matches(':focus-visible') && isInView(focused, 'any');
      const emptyMessage = lastSuccess
        ? t(ja, en)
        : t('一覧を読み込めませんでした', 'Could not load this list');
      renderEntryList(list, count, entries, emptyMessage, (entry) => ({
        onOpen,
        onClose: entry.kind === 'tab' ? () => void closeOpenTab(entry.tabId) : undefined,
      }));

      if (!row || index < 0) return;
      const next = list.children[findEntryIndex(entries, row.dataset.entryId, index)];
      const target = focused === row ? next : next?.querySelector('.close-btn');
      const restored = target instanceof HTMLElement ? target : searchInput;
      if (keepVisible) revealFocus(restored);
      else restored.focus({ preventScroll: true });
    }

    // Compare successful reads per panel. A later failure must not invalidate a
    // good result still waiting for the other half of a tab/session batch.
    function apply(request: number, next: readonly T[] | undefined) {
      if (displayed && (!next || request <= displayed.lastSuccess)) return false;
      displayed = next ? { entries: next, lastSuccess: request } : { entries: [], lastSuccess: 0 };
      redraw();
      return next !== undefined;
    }

    return {
      apply,
      redraw,
      get entries() {
        return displayed?.entries ?? [];
      },
    };
  }

  const tabs = createPanel<OpenTabEntry>('open-tabs', '開いているタブはありません', 'No open tabs');
  const sessions = createPanel<ClosedTabEntry>(
    'closed-tabs',
    '最近閉じたタブはありません',
    'No recently closed tabs',
  );
  const sites = createPanel<TopSiteEntry>(
    'top-sites',
    '履歴がまだありません',
    'No browsing history yet',
  );

  let sessionsPending = false;
  const updates = debounce(() => {
    const withSessions = sessionsPending;
    sessionsPending = false;
    if (!document.hidden) void refreshTabs(withSessions);
  }, 120);

  function schedule(includeSessions: boolean) {
    if (document.hidden) return;
    // A title update must not narrow an already queued session refresh.
    sessionsPending ||= includeSessions;
    updates.schedule();
  }

  function scheduleTabsAndSessions() {
    schedule(true);
  }

  function notifyTabsChanged() {
    onTabsChanged({ openTabs: tabs.entries, closedTabs: sessions.entries });
  }

  async function closeOpenTab(tabId: number) {
    if (await closeTab(tabId)) {
      // Ignore any older read that still includes the closed tab.
      tabs.apply(
        ++nextRequest,
        tabs.entries.filter((tab) => tab.tabId !== tabId),
      );
      notifyTabsChanged();
    }
    scheduleTabsAndSessions();
  }

  async function refreshTabs(includeSessions: boolean) {
    const request = ++nextRequest;
    const [openTabs, closedTabs] = await Promise.all([
      fetchOpenTabs().catch(() => undefined),
      includeSessions ? fetchClosedTabs(getLanguage).catch(() => undefined) : undefined,
    ]);
    if (document.hidden) return;
    const tabsChanged = tabs.apply(request, openTabs);
    const sessionsChanged = includeSessions && sessions.apply(request, closedTabs);
    if (tabsChanged || sessionsChanged) notifyTabsChanged();
  }

  async function refreshTopSites() {
    const request = ++nextRequest;
    const limit = Number(topLimit.value);
    const entries = await fetchTopSites(limit).catch(() => undefined);
    if (limit !== Number(topLimit.value)) return;
    if (sites.apply(request, entries)) {
      grid.style.setProperty(
        '--dashboard-rows',
        String(Math.min(12, Math.max(5, sites.entries.length))),
      );
    }
  }

  browser.tabs.onCreated.addListener(scheduleTabsAndSessions);
  browser.tabs.onRemoved.addListener(scheduleTabsAndSessions);
  browser.tabs.onUpdated.addListener((_tabId, change, tab) => {
    // Firefox reports this page's own load after startup. Keep real URL changes.
    if (change.url === undefined && tab?.url === location.href) return;
    if (change.url !== undefined || change.status === 'complete') scheduleTabsAndSessions();
    else if (change.title !== undefined) schedule(false);
  });
  browser.sessions.onChanged.addListener(scheduleTabsAndSessions);

  return {
    scheduleTabsAndSessions,
    refreshTopSites,
    refresh() {
      updates.cancel();
      sessionsPending = false;
      void refreshTabs(true);
      void refreshTopSites();
    },
    redraw() {
      tabs.redraw();
      sessions.redraw();
      sites.redraw();
    },
  };
}
