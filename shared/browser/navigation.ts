import { browser } from 'wxt/browser';
import type { OpenTabEntry, UnifiedEntry } from '../entries';
import { isFileUrl, isHttpUrl, isNavigableUrl, normalizeDedupUrl } from '../urls';
import { activateOpenTab, fetchOpenTabs } from './tabs';

export type OpenEntryResult = { ok: true } | { ok: false; reason: 'file-url-blocked' | 'failed' };

async function findMatchingOpenTab(url: string): Promise<OpenTabEntry | undefined> {
  try {
    const normalized = normalizeDedupUrl(url);
    const tabs = await fetchOpenTabs();
    return tabs.find((tab) => normalizeDedupUrl(tab.url) === normalized);
  } catch {
    return undefined;
  }
}

export async function openEntry(
  entry: UnifiedEntry,
  options: { openInNewTab?: boolean } = {},
): Promise<OpenEntryResult> {
  try {
    if (entry.kind === 'tab') {
      await activateOpenTab(entry.tabId, entry.windowId);
      return { ok: true };
    }

    if (entry.kind === 'closed') {
      await browser.sessions.restore(entry.sessionId);
      return { ok: true };
    }

    if (!isNavigableUrl(entry.url)) return { ok: false, reason: 'failed' };
    if (isFileUrl(entry.url)) {
      const openMatch = await findMatchingOpenTab(entry.url);
      if (openMatch) {
        try {
          await activateOpenTab(openMatch.tabId, openMatch.windowId);
          return { ok: true };
        } catch {
          // Fall through to opening the URL directly if the tab is no longer available.
        }
      }
    }

    if (options.openInNewTab) {
      await browser.tabs.create({ url: entry.url, active: false });
      return { ok: true };
    }

    await browser.tabs.update({ url: entry.url });
    return { ok: true };
  } catch {
    if (
      entry.kind !== 'tab' &&
      entry.kind !== 'closed' &&
      !options.openInNewTab &&
      isHttpUrl(entry.url) &&
      typeof window !== 'undefined'
    ) {
      window.location.assign(entry.url);
      return { ok: true };
    }
    return {
      ok: false,
      reason: entry.kind !== 'tab' && isFileUrl(entry.url) ? 'file-url-blocked' : 'failed',
    };
  }
}
