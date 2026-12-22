import { browser } from 'wxt/browser';
import type { HistoryEntry, TopSiteEntry } from '../entries';
import { formatHost, isNavigableUrl } from '../urls';

export function supportsTopSitesLimit(): boolean {
  return import.meta.env.BROWSER === 'firefox';
}

export async function fetchTopSites(limit = 12): Promise<TopSiteEntry[]> {
  // WXT types the shared API with Chrome's signature; Firefox also accepts options.
  const firefoxTopSites: {
    get(options: { limit: number }): Promise<{ url: string; title: string }[]>;
  } = browser.topSites;
  const sites = supportsTopSitesLimit()
    ? await firefoxTopSites.get({ limit })
    : await browser.topSites.get();
  return sites
    .filter((site) => isNavigableUrl(site.url))
    .slice(0, limit)
    .map((site) => ({
      kind: 'top',
      title: site.title || formatHost(site.url),
      url: site.url,
    }));
}

export async function searchHistory(query: string, maxResults = 15): Promise<HistoryEntry[]> {
  try {
    const items = await browser.history.search({
      text: query,
      maxResults,
      startTime: 0,
    });

    const entries: HistoryEntry[] = [];
    for (const item of items) {
      if (!item.url || !isNavigableUrl(item.url)) continue;
      entries.push({
        kind: 'history',
        title: item.title || formatHost(item.url),
        url: item.url,
      });
    }
    return entries;
  } catch {
    return [];
  }
}
