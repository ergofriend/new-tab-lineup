import { batch, computed, signal, type ReadonlySignal } from '@preact/signals';
import { browser } from 'wxt/browser';
import { displayLanguage } from './language';
import { debounce } from './scheduling';
import { closeTab, fetchClosedTabs, fetchOpenTabs, fetchTopSites } from './services/browser-data';
import type { ClosedTabEntry, OpenTabEntry, TopSiteEntry } from './types';

export type DashboardEntry = OpenTabEntry | ClosedTabEntry | TopSiteEntry;
export type Dashboard = ReturnType<typeof createDashboard>;

function createPanel<T extends DashboardEntry>() {
  const empty: readonly T[] = [];
  const displayed = signal<{ readonly entries: readonly T[]; readonly lastSuccess: number }>();
  // Compare successful reads per panel. A later failure must not invalidate a
  // good result still waiting for the other half of a tab/session batch.
  function apply(request: number, next: readonly T[] | undefined) {
    const previous = displayed.peek();
    if (previous && (!next || request <= previous.lastSuccess)) return;
    displayed.value = next
      ? { entries: next, lastSuccess: request }
      : { entries: empty, lastSuccess: 0 };
  }

  return {
    apply,
    displayed,
    entries: computed(() => displayed.value?.entries ?? empty),
  };
}

export function createDashboard(topLimit: ReadonlySignal<number>) {
  let nextRequest = 0;
  const tabs = createPanel<OpenTabEntry>();
  const sessions = createPanel<ClosedTabEntry>();
  const sites = createPanel<TopSiteEntry>();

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

  async function closeOpenTab(tabId: number) {
    if (await closeTab(tabId)) {
      // Ignore any older read that still includes the closed tab.
      tabs.apply(
        ++nextRequest,
        tabs.entries.value.filter((tab) => tab.tabId !== tabId),
      );
    }
    scheduleTabsAndSessions();
  }

  async function refreshTabs(includeSessions: boolean) {
    const request = ++nextRequest;
    const [openTabs, closedTabs] = await Promise.all([
      fetchOpenTabs().catch(() => undefined),
      includeSessions
        ? fetchClosedTabs(() => displayLanguage.value).catch(() => undefined)
        : undefined,
    ]);
    if (document.hidden) return;
    // A tab can move between these lists. Search should see the complete update once.
    batch(() => {
      tabs.apply(request, openTabs);
      if (includeSessions) sessions.apply(request, closedTabs);
    });
  }

  async function refreshTopSites() {
    const request = ++nextRequest;
    const limit = topLimit.value;
    const entries = await fetchTopSites(limit).catch(() => undefined);
    if (limit === topLimit.value) sites.apply(request, entries);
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

  // The initial subscription reads the saved limit before issuing the first request.
  topLimit.subscribe(() => {
    if (!document.hidden) void refreshTopSites();
  });
  void refreshTabs(true);

  return {
    tabs: tabs.displayed,
    sessions: sessions.displayed,
    sites: sites.displayed,
    openTabs: tabs.entries,
    closedTabs: sessions.entries,
    rows: computed(() => Math.min(12, Math.max(5, sites.entries.value.length))),
    close: (id: number) => void closeOpenTab(id),
    scheduleTabsAndSessions,
    refresh() {
      updates.cancel();
      sessionsPending = false;
      void refreshTabs(true);
      void refreshTopSites();
    },
  };
}
