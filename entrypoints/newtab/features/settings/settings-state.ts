import { signal } from '@preact/signals';
import { supportsTopSitesLimit } from '@/shared/browser/history';
import { getDisplayLanguage } from '@/shared/browser/runtime';
import type { Language } from '@/shared/i18n';
import { readSetting, watchSetting, storagePrefix } from '@/shared/local-settings';
import { applyTheme, readTheme, themeKey, type Theme } from '@/shared/theme';
import type { Notices } from '../../ui/actions';
import { displayLanguage, messages, setLanguage } from '../../ui/language';
import { createDisplayStyles } from './display-styles';
import { bindPageLimit } from './page-limit';

export const topSiteLimits = [5, 12, 25, 50, 100];
export type Settings = ReturnType<typeof createSettings>;

export function createSettings(showStatus: Notices['showStatus']) {
  const saveFailed = signal(false);
  function settingsFailed() {
    saveFailed.value = true;
    showStatus((text) => text.settings.saveError, 'error');
  }

  function clearError() {
    saveFailed.value = false;
  }

  function saveSetting(key: string, value: string) {
    try {
      window.localStorage.setItem(key, value);
      clearError();
      return true;
    } catch {
      settingsFailed();
      return false;
    }
  }

  const topLimitKey = storagePrefix + 'top-sites-limit';
  const topLimit = signal(12);
  if (supportsTopSitesLimit()) {
    watchSetting(topLimitKey, () => {
      const saved = readSetting(topLimitKey, String(topLimit.peek()));
      topLimit.value = topSiteLimits.find((limit) => String(limit) === saved) ?? 12;
    });
  }

  const folderRows = bindPageLimit({ onError: settingsFailed, onSaved: clearError });
  const styles = createDisplayStyles(saveSetting, folderRows);
  styles.showUrls.subscribe((enabled) => {
    document.documentElement.classList.toggle('show-urls', enabled);
  });

  const languageKey = storagePrefix + 'language';
  const theme = signal<Theme>('system');
  const showOpenTabsKey = storagePrefix + 'show-open-tabs';
  const showOpenTabs = signal(true);
  watchSetting(showOpenTabsKey, () => {
    showOpenTabs.value = readSetting(showOpenTabsKey, String(showOpenTabs.peek())) !== 'false';
  });

  watchSetting(themeKey, () => {
    theme.value = readTheme();
  });
  theme.subscribe(applyTheme);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (theme.peek() === 'system') applyTheme('system');
  });

  watchSetting(languageKey, () => {
    setLanguage(getDisplayLanguage(readSetting(languageKey)));
  });
  displayLanguage.subscribe((language) => {
    document.documentElement.lang = language;
    document.title = messages.value.title;
  });

  return {
    ...styles,
    saveFailed,
    clearError,
    topLimit,
    theme,
    showOpenTabs,
    toggleOpenTabs: (enabled: boolean) => {
      if (!saveSetting(showOpenTabsKey, String(enabled))) return false;
      showOpenTabs.value = enabled;
      return true;
    },
    chooseTopLimit: (value: number) => {
      if (!topSiteLimits.includes(value) || !saveSetting(topLimitKey, String(value))) return false;
      topLimit.value = value;
      return true;
    },
    chooseLanguage: (value: Language) => {
      // An explicit choice overrides future browser locale changes, even if it matches today.
      if (saveSetting(languageKey, value)) setLanguage(value);
    },
    chooseTheme: (value: Theme) => {
      if (saveSetting(themeKey, value)) theme.value = value;
    },
  };
}
