import { browser } from 'wxt/browser';
import { storagePrefix } from '@/shared/local-settings';

const pageLimitKey = 'saved-page-limit';
export type PageLimit = 3 | 5 | 10;
const legacyContentsKey = 'saved-contents';

export async function savePageLimit(limit: PageLimit) {
  const key = storagePrefix + pageLimitKey;
  const local = browser.storage?.local;
  if (!local || window.localStorage.getItem(key) !== null)
    window.localStorage.setItem(key, JSON.stringify(limit));
  else await local.set({ [pageLimitKey]: limit });
}

function readPreference(key: string, stored: unknown): unknown {
  const raw = window.localStorage.getItem(storagePrefix + key);
  if (raw === null) return stored;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return stored;
  }
}

export async function loadPageLimit(): Promise<PageLimit> {
  // A missing key inherits the old mode. An explicit null uses the default.
  const saved = await browser.storage?.local?.get([pageLimitKey, legacyContentsKey]);
  const limit = readPreference(pageLimitKey, saved?.[pageLimitKey]);
  if (limit === 3 || limit === 5 || limit === 10) return limit;
  if (limit === 'all') return 10;
  if (
    limit === undefined &&
    readPreference(legacyContentsKey, saved?.[legacyContentsKey]) === 'always'
  )
    return 10;
  return 5;
}

export function onPageLimitChanged(refresh: () => void) {
  browser.storage?.onChanged?.addListener((changes, area) => {
    const change = changes[pageLimitKey];
    // Firefox may report unchanged keys.
    if (area === 'local' && change && change.newValue !== change.oldValue) refresh();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key === storagePrefix + pageLimitKey) refresh();
  });
}
