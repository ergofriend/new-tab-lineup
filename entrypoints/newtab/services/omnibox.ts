import { browser, type Browser } from 'wxt/browser';
import type { Language } from '../language';
import { buildUnifiedSearchResults, normalizeDedupUrl } from '../search';
import type { EntryKind, UnifiedEntry } from '../types';
import {
  fetchBookmarks,
  fetchClosedTabs,
  fetchOpenTabs,
  formatHost,
  searchHistory,
} from './browser-data';

export type OmniboxDisposition = 'currentTab' | 'newForegroundTab' | 'newBackgroundTab';

export const OMNIBOX_MAX_RESULTS = 6;

const KIND_LABELS: Record<EntryKind, { ja: string; en: string }> = {
  tab: { ja: 'タブ', en: 'Tab' },
  closed: { ja: '最近閉じたタブ', en: 'Closed' },
  bookmark: { ja: 'ブックマーク', en: 'Bookmark' },
  history: { ja: '履歴', en: 'History' },
  top: { ja: 'よく見るサイト', en: 'Top' },
};

export function escapeOmniboxXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function detectOmniboxLanguage(): Language {
  try {
    const uiLang = browser.i18n?.getUILanguage?.() ?? '';
    return uiLang.toLowerCase().startsWith('en') ? 'en' : 'ja';
  } catch {
    return 'ja';
  }
}

export function supportsOmniboxXmlMarkup(): boolean {
  return !import.meta.env.FIREFOX;
}

export function getOmniboxDefaultSuggestion(
  options: {
    supportsXmlMarkup?: boolean;
    language?: Language;
  } = {},
): Browser.omnibox.DefaultSuggestResult {
  const supportsXml = options.supportsXmlMarkup ?? supportsOmniboxXmlMarkup();
  const language = options.language ?? detectOmniboxLanguage();

  if (supportsXml) {
    return {
      description:
        language === 'en'
          ? 'Search tabs, bookmarks, and history: <match>%s</match>'
          : 'タブ・ブックマーク・履歴を検索: <match>%s</match>',
    };
  }
  return {
    description:
      language === 'en' ? 'Search tabs, bookmarks, and history' : 'タブ・ブックマーク・履歴を検索',
  };
}

export function formatOmniboxSuggestion(
  entry: UnifiedEntry,
  options: { supportsXmlMarkup?: boolean; language?: Language } = {},
): Browser.omnibox.SuggestResult {
  const supportsXml = options.supportsXmlMarkup ?? supportsOmniboxXmlMarkup();
  const language = options.language ?? detectOmniboxLanguage();
  const label = KIND_LABELS[entry.kind][language];
  const host = formatHost(entry.url);

  const description = supportsXml
    ? `<dim>[${escapeOmniboxXml(label)}]</dim> ${escapeOmniboxXml(entry.title)} <dim>—</dim> <url>${escapeOmniboxXml(host)}</url>`
    : `[${label}] ${entry.title} — ${host}`;

  return {
    content: entry.url,
    description,
  };
}

export async function searchOmniboxEntries(
  query: string,
  limit = OMNIBOX_MAX_RESULTS,
): Promise<UnifiedEntry[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const [tabsResult, closedResult, bookmarksResult, historyResult] = await Promise.allSettled([
    fetchOpenTabs(),
    fetchClosedTabs(),
    fetchBookmarks(),
    searchHistory(trimmed, Math.max(limit * 2, 15)),
  ]);

  return buildUnifiedSearchResults({
    query: trimmed,
    openTabs: tabsResult.status === 'fulfilled' ? tabsResult.value : [],
    closedTabs: closedResult.status === 'fulfilled' ? closedResult.value : [],
    allBookmarks: bookmarksResult.status === 'fulfilled' ? bookmarksResult.value.allBookmarks : [],
    historyEntries: historyResult.status === 'fulfilled' ? historyResult.value : [],
    limit,
  });
}

function isNavigableUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'chrome:' ||
      parsed.protocol === 'edge:' ||
      parsed.protocol === 'brave:' ||
      parsed.protocol === 'about:' ||
      parsed.protocol === 'file:'
    );
  } catch {
    return false;
  }
}

async function openUrlWithDisposition(
  url: string,
  disposition: OmniboxDisposition,
): Promise<boolean> {
  if (disposition === 'newForegroundTab') {
    await browser.tabs.create({ url, active: true });
    return true;
  }
  if (disposition === 'newBackgroundTab') {
    await browser.tabs.create({ url, active: false });
    return true;
  }
  await browser.tabs.update({ url });
  return true;
}

async function activateEntryWithDisposition(
  entry: UnifiedEntry,
  disposition: OmniboxDisposition,
): Promise<boolean> {
  if (entry.kind === 'tab') {
    await browser.tabs.update(entry.tabId, { active: true });
    if (entry.windowId !== undefined) {
      await browser.windows.update(entry.windowId, { focused: true });
    }
    return true;
  }

  if (entry.kind === 'closed') {
    if (disposition === 'newBackgroundTab') {
      await browser.tabs.create({ url: entry.url, active: false });
      return true;
    }
    await browser.sessions.restore(entry.sessionId);
    return true;
  }

  return openUrlWithDisposition(entry.url, disposition);
}

export async function openOmniboxTarget(
  text: string,
  disposition: OmniboxDisposition,
  cachedEntries: readonly UnifiedEntry[] = [],
): Promise<boolean> {
  const trimmed = text.trim();
  if (!trimmed) return false;

  const normalized = normalizeDedupUrl(trimmed);

  // Check cached suggestions first, then live open tabs for matching URLs.
  const cachedMatch = cachedEntries.find((entry) => normalizeDedupUrl(entry.url) === normalized);
  if (cachedMatch) {
    try {
      return await activateEntryWithDisposition(cachedMatch, disposition);
    } catch {
      if (isNavigableUrl(cachedMatch.url)) {
        return openUrlWithDisposition(cachedMatch.url, disposition);
      }
      return false;
    }
  }

  if (isNavigableUrl(trimmed)) {
    try {
      const openTabs = await fetchOpenTabs();
      const openMatch = openTabs.find((tab) => normalizeDedupUrl(tab.url) === normalized);
      if (openMatch) {
        return await activateEntryWithDisposition(openMatch, disposition);
      }
    } catch {
      // Fall through to opening the URL directly.
    }
    return openUrlWithDisposition(trimmed, disposition);
  }

  // User pressed Enter directly on a raw search query: open the highest-priority match.
  const matches = await searchOmniboxEntries(trimmed, 1);
  const top = matches[0];
  if (!top) return false;
  return activateEntryWithDisposition(top, disposition);
}
