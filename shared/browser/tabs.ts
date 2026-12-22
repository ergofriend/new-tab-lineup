import { browser } from 'wxt/browser';
import type { ClosedTabEntry, OpenTabEntry } from '../entries';
import { formatHost } from '../urls';
import { isNewTabUrl, type Language } from './runtime';

export async function fetchOpenTabs(): Promise<OpenTabEntry[]> {
  const tabs = await browser.tabs.query({});
  const entries: OpenTabEntry[] = [];

  for (const tab of tabs) {
    if (tab.id === undefined || !tab.url || isNewTabUrl(tab.url)) continue;
    entries.push({
      kind: 'tab',
      title: tab.title || formatHost(tab.url),
      url: tab.url,
      tabId: tab.id,
      windowId: tab.windowId,
      favIconUrl: tab.favIconUrl,
    });
  }
  return entries;
}

// Window titles follow the page's live language. The omnibox uses the browser locale
// and can run in a background worker without loading the UI.
export async function fetchClosedTabs(readLanguage: () => Language): Promise<ClosedTabEntry[]> {
  const sessions = await browser.sessions.getRecentlyClosed({
    maxResults: browser.sessions.MAX_SESSION_RESULTS ?? 25,
  });
  const entries: ClosedTabEntry[] = [];

  for (const session of sessions) {
    if (session.tab?.url && session.tab.sessionId && !isNewTabUrl(session.tab.url)) {
      entries.push({
        kind: 'closed',
        title: session.tab.title || formatHost(session.tab.url),
        url: session.tab.url,
        sessionId: session.tab.sessionId,
        favIconUrl: session.tab.favIconUrl,
      });
    } else if (session.window?.tabs && session.window.sessionId) {
      const representative =
        session.window.tabs.find((tab) => tab.url && !isNewTabUrl(tab.url)) ??
        session.window.tabs.find((tab) => tab.url);

      if (representative?.url) {
        const count = session.window.tabs.length;
        const title = representative.title || formatHost(representative.url);
        entries.push({
          kind: 'closed',
          get title() {
            const label =
              readLanguage() === 'ja'
                ? count + '個のタブ'
                : count + (count === 1 ? ' tab' : ' tabs');
            return `${label} (${title})`;
          },
          url: representative.url,
          sessionId: session.window.sessionId,
          favIconUrl: representative.favIconUrl,
        });
      }
    }
  }
  return entries;
}

export async function activateOpenTab(tabId: number, windowId?: number): Promise<void> {
  await browser.tabs.update(tabId, { active: true });
  if (windowId !== undefined) {
    try {
      await browser.windows.update(windowId, { focused: true });
    } catch {
      // Focusing the window is best-effort once the target tab is active.
    }
  }
}

export async function closeTab(tabId: number): Promise<boolean> {
  try {
    await browser.tabs.remove(tabId);
    return true;
  } catch {
    return false;
  }
}

export function onTabActivity(onChange: () => void, onTitleChange: () => void) {
  browser.tabs.onCreated.addListener(onChange);
  browser.tabs.onRemoved.addListener(onChange);
  browser.tabs.onUpdated.addListener((_tabId, change, tab) => {
    // Firefox reports this page's own load after startup. Keep real URL changes.
    if (change.url === undefined && tab?.url === location.href) return;
    if (change.url !== undefined || change.status === 'complete') onChange();
    else if (change.title !== undefined) onTitleChange();
  });
  browser.sessions.onChanged.addListener(onChange);
}
