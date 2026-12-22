import { browser } from 'wxt/browser';
import { readSetting, storagePrefix } from '@/shared/local-settings';

const pageLimitKey = 'saved-page-limit';
const legacyContentsKey = 'saved-contents';
const keys = [pageLimitKey, legacyContentsKey];
export type PageLimit = 3 | 5 | 10;

export async function savePageLimit(limit: PageLimit) {
  const key = storagePrefix + pageLimitKey;
  const local = browser.storage?.local;
  // Existing web preferences take precedence, so failures writing one must surface.
  if (local && readSetting(key) === null) {
    await local.set({ [pageLimitKey]: limit });
    return;
  }
  window.localStorage.setItem(key, JSON.stringify(limit));
}

function readWebPreference(key: string): unknown {
  const raw = readSetting(storagePrefix + key);
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

function parseLimit(value: unknown): PageLimit {
  if (value === 3 || value === 5 || value === 10) return value;
  return value === 'all' ? 10 : 5;
}

export async function loadPageLimit(): Promise<PageLimit> {
  // A missing key inherits the old mode. An explicit null uses the default.
  const web = readWebPreference(pageLimitKey);
  if (web !== undefined) return parseLimit(web);
  const saved = await browser.storage?.local?.get(keys);
  if (saved?.[pageLimitKey] !== undefined) return parseLimit(saved[pageLimitKey]);
  const legacy = readWebPreference(legacyContentsKey);
  const mode = legacy === undefined ? saved?.[legacyContentsKey] : legacy;
  return mode === 'always' ? 10 : 5;
}

export function onPageLimitChanged(refresh: () => void) {
  browser.storage?.onChanged?.addListener((changes, area) => {
    // Firefox may report unchanged keys.
    if (area === 'local' && keys.some((key) => changes[key]?.newValue !== changes[key]?.oldValue))
      refresh();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === null || keys.some((key) => event.key === storagePrefix + key)) refresh();
  });
}
