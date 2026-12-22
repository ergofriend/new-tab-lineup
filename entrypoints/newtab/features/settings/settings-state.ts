import { signal, type ReadonlySignal } from '@preact/signals';
import { supportsTopSitesLimit } from '@/shared/browser/history';
import { getDisplayLanguage } from '@/shared/browser/runtime';
import type { Language } from '@/shared/i18n';
import { readSetting, watchSetting, storagePrefix } from '@/shared/local-settings';
import { createRequestGuard } from '@/shared/scheduling';
import { applyTheme, readTheme, themeKey, type Theme } from '@/shared/theme';
import type { Notices } from '../../ui/actions';
import { displayLanguage, messages, setLanguage } from '../../ui/language';
import { loadPageLimit, onPageLimitChanged, savePageLimit, type PageLimit } from './page-limit';

export const topSiteLimits = [5, 12, 25, 50, 100];
type SwitchId = 'show-open-tabs' | 'card-scroll' | 'show-urls';

export interface Settings {
  theme: ReadonlySignal<Theme>;
  limit: ReadonlySignal<PageLimit>;
  topLimit: ReadonlySignal<number>;
  switches: Record<SwitchId, ReadonlySignal<boolean>>;
  chooseLanguage: (value: Language) => void;
  chooseTheme: (value: Theme) => void;
  chooseLimit: (value: PageLimit) => void;
  chooseTopLimit: (value: number) => boolean;
  toggle: (id: SwitchId, enabled: boolean) => boolean;
}

function bindPageLimit(onError: () => void) {
  const pageLimit = signal<PageLimit>(5);
  const requests = createRequestGuard();
  // A second choice can restore the displayed limit while the first write is pending.
  let pendingLimit: Promise<void> | undefined;
  function chooseLimit(limit: PageLimit) {
    if (!pendingLimit && limit === pageLimit.value) return;
    const write = persistLimit(limit)
      .catch(onError)
      .finally(() => {
        if (pendingLimit === write) pendingLimit = undefined;
      });
    pendingLimit = write;
  }

  async function persistLimit(limit: PageLimit) {
    if (pendingLimit) await pendingLimit;
    const isCurrent = requests.begin();
    await savePageLimit(limit);
    // Extension storage may already have notified us. Local storage skips this tab.
    if (isCurrent()) pageLimit.value = limit;
  }

  async function refreshLimit() {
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

  return { limit: pageLimit, chooseLimit };
}

export function createSettings(showStatus: Notices['showStatus']): Settings {
  function settingsFailed() {
    showStatus((text) => text.settings.saveError, 'error');
  }

  function saveSetting(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      settingsFailed();
      return false;
    }
  }

  const topLimitKey = storagePrefix + 'top-sites-limit';
  const topLimit = signal(12);
  if (supportsTopSitesLimit()) {
    const restore = () => {
      const saved = readSetting(topLimitKey, String(topLimit.value));
      topLimit.value = topSiteLimits.find((limit) => String(limit) === saved) ?? 12;
    };
    restore();
    watchSetting(topLimitKey, restore);
  }

  const languageKey = storagePrefix + 'language';
  const theme = signal(readTheme());
  const switches = {
    'show-open-tabs': signal(true),
    'card-scroll': signal(true),
    'show-urls': signal(false),
  };

  for (const [id, enabled] of Object.entries(switches)) {
    const key = storagePrefix + id;
    const fallback = enabled.value;
    const restore = () => {
      const stored = readSetting(key, String(enabled.value));
      enabled.value = stored === null ? fallback : stored === 'true';
    };
    restore();
    watchSetting(key, restore);
  }
  switches['show-urls'].subscribe((enabled) => {
    document.documentElement.classList.toggle('show-urls', enabled);
  });

  theme.subscribe(applyTheme);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (theme.value === 'system') applyTheme('system');
  });
  watchSetting(themeKey, () => {
    theme.value = readTheme();
  });

  setLanguage(getDisplayLanguage(readSetting(languageKey)));
  displayLanguage.subscribe((language) => {
    document.documentElement.lang = language;
    document.title = messages.value.title;
  });

  return {
    ...bindPageLimit(settingsFailed),
    topLimit,
    theme,
    switches,
    chooseTopLimit(value) {
      if (!topSiteLimits.includes(value) || !saveSetting(topLimitKey, String(value))) return false;
      topLimit.value = value;
      return true;
    },
    chooseLanguage(value) {
      // An explicit choice overrides future browser locale changes, even if it matches today.
      if (saveSetting(languageKey, value)) setLanguage(value);
    },
    chooseTheme(value) {
      if (saveSetting(themeKey, value)) theme.value = value;
    },
    toggle(id, enabled) {
      if (!saveSetting(storagePrefix + id, String(enabled))) return false;
      switches[id].value = enabled;
      return true;
    },
  };
}
