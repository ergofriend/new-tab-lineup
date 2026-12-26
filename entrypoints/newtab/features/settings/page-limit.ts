import { computed, signal } from '@preact/signals';
import { createRequestGuard } from '@/shared/scheduling';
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

export async function loadPageLimit(): Promise<PageLimit | undefined> {
  // A missing key inherits the old mode. An explicit null uses the default.
  const web = readWebPreference(pageLimitKey);
  if (web !== undefined) return parseLimit(web);
  const saved = await browser.storage?.local?.get(keys);
  if (saved?.[pageLimitKey] !== undefined) return parseLimit(saved[pageLimitKey]);
  const legacy = readWebPreference(legacyContentsKey);
  const mode = legacy === undefined ? saved?.[legacyContentsKey] : legacy;
  if (mode === undefined) return undefined;
  return mode === 'always' ? 10 : 5;
}

function onPageLimitChanged(refresh: () => void) {
  browser.storage?.onChanged?.addListener((changes, area) => {
    // Firefox may report unchanged keys.
    if (area === 'local' && keys.some((key) => changes[key]?.newValue !== changes[key]?.oldValue))
      refresh();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === null || keys.some((key) => event.key === storagePrefix + key)) refresh();
  });
}

export function bindPageLimit({ onError, onSaved }: { onError: () => void; onSaved: () => void }) {
  const pageLimit = signal<PageLimit>();
  const requested = signal<PageLimit>();
  const requests = createRequestGuard();
  // A second choice can restore the displayed limit while the first write is pending.
  let pendingLimit: Promise<void> | undefined;
  function chooseLimit(limit: PageLimit) {
    if (limit === (requested.peek() ?? pageLimit.peek())) return true;
    requested.value = limit;
    const write = persistLimit(limit)
      .catch(onError)
      .finally(() => {
        if (pendingLimit === write) {
          pendingLimit = undefined;
          requested.value = undefined;
        }
      });
    pendingLimit = write;
    return true;
  }

  async function persistLimit(limit: PageLimit) {
    // Yield even on the first write so its storage events see pendingLimit.
    await pendingLimit;
    await savePageLimit(limit);
    requests.invalidate();
    pageLimit.value = limit;
    onSaved();
  }

  async function refreshLimit() {
    // A storage event or visibility change can arrive before the write resolves.
    if (pendingLimit) await pendingLimit;
    const isCurrent = requests.begin();
    try {
      const value = await loadPageLimit();
      if (isCurrent()) pageLimit.value = value;
    } catch {
      // Keep the last committed selection on read failures.
    }
  }
  onPageLimitChanged(() => void refreshLimit());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshLimit();
  });
  void refreshLimit();

  return { limit: computed(() => requested.value ?? pageLimit.value), chooseLimit };
}
