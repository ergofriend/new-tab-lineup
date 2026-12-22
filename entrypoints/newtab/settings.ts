import { signal, type ReadonlySignal } from '@preact/signals';
import { displayLanguage, setLanguage, t, type Language } from './language';
import { readSetting, watchSetting } from './local-settings';
import { createRequestGuard } from './scheduling';
import {
  getDisplayLanguage,
  loadPageLimit,
  onPageLimitChanged,
  savePageLimit,
  supportsTopSitesLimit,
  type PageLimit,
} from './services/browser-data';
import { applyTheme, readTheme, themeKey, type Theme } from './theme';
import type { Toaster } from './toaster';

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

export function createSettings(showStatus: Toaster['showStatus']): Settings {
  function settingsFailed() {
    showStatus('表示設定を保存できませんでした', 'Could not save view settings', 'error');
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

  const topLimitKey = 'clean-new-tab:top-sites-limit';
  const topLimit = signal(12);
  if (supportsTopSitesLimit()) {
    const restore = () => {
      const saved = readSetting(topLimitKey, String(topLimit.value));
      topLimit.value = topSiteLimits.find((limit) => String(limit) === saved) ?? 12;
    };
    restore();
    watchSetting(topLimitKey, restore);
  }

  const languageKey = 'clean-new-tab:language';
  const theme = signal(readTheme());
  const switches = {
    'show-open-tabs': signal(true),
    'card-scroll': signal(true),
    'show-urls': signal(false),
  };

  for (const [id, enabled] of Object.entries(switches)) {
    const key = 'clean-new-tab:' + id;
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
    document.title = t('新しいタブ', 'New Tab');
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
      if (!saveSetting('clean-new-tab:' + id, String(enabled))) return false;
      switches[id].value = enabled;
      return true;
    },
  };
}
