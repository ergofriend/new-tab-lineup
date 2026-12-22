import { signal } from '@preact/signals';
import { refreshFaviconContrast } from './favicon-contrast';
import { getLanguage, setLanguage, t, type Language } from './language';
import { readSetting, watchSetting } from './local-settings';
import { getRequiredElement } from './render';
import { createRequestGuard } from './scheduling';
import { mountSettings } from './settings-panel';
import {
  getDisplayLanguage,
  loadPageLimit,
  onPageLimitChanged,
  savePageLimit,
  supportsTopSitesLimit,
  type PageLimit,
} from './services/browser-data';
import { applyTheme, readTheme, themeKey } from './theme';
import type { Toaster } from './toaster';

interface SettingsOptions {
  dashboardGrid: HTMLElement;
  topLimit: HTMLSelectElement;
  savedList: HTMLElement;
  onTopLimitChange: () => void;
  onUrlVisibilityChange: () => void;
  onLanguageChange: () => void;
  showStatus: Toaster['showStatus'];
}

// Capture the Japanese text once, before rendering any titles or folder names.
function bindTemplateLabels() {
  const localizedLabels = Array.from(
    document.querySelectorAll<HTMLElement>('[data-en]'),
    (element) => ({
      element,
      ja: element.textContent,
      en: element.dataset.en ?? '',
    }),
  );
  const localizedPlaceholders = Array.from(
    document.querySelectorAll<HTMLInputElement>('[data-en-placeholder]'),
    (element) => ({
      element,
      ja: element.placeholder,
      en: element.dataset.enPlaceholder ?? '',
    }),
  );
  const accessibleLabels = Array.from(
    document.querySelectorAll<HTMLElement>('[data-en-label]'),
    (element) => ({
      element,
      ja: element.getAttribute('aria-label') ?? '',
      en: element.dataset.enLabel ?? '',
    }),
  );
  return () => {
    for (const { element, ja, en } of localizedLabels) element.textContent = t(ja, en);
    for (const { element, ja, en } of accessibleLabels)
      element.setAttribute('aria-label', t(ja, en));
    for (const { element, ja, en } of localizedPlaceholders) element.placeholder = t(ja, en);
  };
}

function bindPageLimit(savedList: HTMLElement, onError: () => void) {
  const pageLimit = signal<PageLimit>(5);
  pageLimit.subscribe((value) => savedList.style.setProperty('--visible-rows', String(value)));
  const requests = createRequestGuard();
  // A second choice can restore the displayed limit while the first write is pending.
  let pendingLimit: Promise<void> | undefined;
  function chooseLimit(value: string) {
    const limit = Number(value);
    if (limit !== 3 && limit !== 5 && limit !== 10) return;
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

export function bindSettings({
  dashboardGrid,
  topLimit,
  savedList,
  onTopLimitChange,
  onUrlVisibilityChange,
  onLanguageChange,
  showStatus,
}: SettingsOptions) {
  const translateLabels = bindTemplateLabels();
  const settingsDialog = getRequiredElement('settings-dialog', HTMLDialogElement);
  const openSettings = getRequiredElement('open-settings', HTMLButtonElement);
  openSettings.addEventListener('click', () => settingsDialog.showModal());
  settingsDialog.addEventListener('close', () => {
    if (!settingsDialog.open && document.activeElement === document.body) openSettings.focus();
  });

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

  function bindTopSitesLimit() {
    if (!supportsTopSitesLimit()) return;
    const topLimitKey = 'clean-new-tab:top-sites-limit';
    let appliedTopLimit = topLimit.value;
    function restoreTopLimit() {
      const stored = readSetting(topLimitKey, appliedTopLimit);
      appliedTopLimit = Array.from(topLimit.options).some((option) => option.value === stored)
        ? String(stored)
        : '12';
      topLimit.value = appliedTopLimit;
    }
    restoreTopLimit();
    topLimit.hidden = false;
    topLimit.addEventListener('change', () => {
      if (!saveSetting(topLimitKey, topLimit.value)) {
        topLimit.value = appliedTopLimit;
        return;
      }
      appliedTopLimit = topLimit.value;
      onTopLimitChange();
    });
    watchSetting(topLimitKey, () => {
      const previous = topLimit.value;
      restoreTopLimit();
      if (previous !== topLimit.value && !document.hidden) onTopLimitChange();
    });
  }

  const languageKey = 'clean-new-tab:language';
  const theme = signal(readTheme());
  const switches = {
    'show-open-tabs': signal(true),
    'card-scroll': signal(true),
    'show-urls': signal(false),
  };
  const openTabsPanel = getRequiredElement('open-tabs-panel', HTMLElement);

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
  switches['show-open-tabs'].subscribe((enabled) => {
    openTabsPanel.hidden = !enabled;
  });
  switches['card-scroll'].subscribe((enabled) => {
    dashboardGrid.classList.toggle('expand-cards', !enabled);
  });
  switches['show-urls'].subscribe((enabled) => {
    onUrlVisibilityChange();
    document.documentElement.classList.toggle('show-urls', enabled);
  });

  function syncTheme() {
    applyTheme(theme.value);
    refreshFaviconContrast();
  }
  theme.subscribe(syncTheme);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (theme.value === 'system') syncTheme();
  });
  watchSetting(themeKey, () => {
    theme.value = readTheme();
  });

  function applyLanguage(language: Language) {
    setLanguage(language);
    document.documentElement.lang = language;
    document.title = t('新しいタブ', 'New Tab');
    translateLabels();
  }

  applyLanguage(getDisplayLanguage(readSetting(languageKey)));
  mountSettings(settingsDialog, {
    ...bindPageLimit(savedList, settingsFailed),
    theme,
    switches,
    chooseLanguage(value) {
      // An explicit choice overrides future browser locale changes, even if it matches today.
      if (!saveSetting(languageKey, value) || value === getLanguage()) return;
      applyLanguage(getDisplayLanguage(value));
      onLanguageChange();
    },
    chooseTheme(value) {
      if (saveSetting(themeKey, value)) theme.value = readTheme();
    },
    toggle(id, enabled) {
      if (!saveSetting('clean-new-tab:' + id, String(enabled))) return false;
      switches[id].value = enabled;
      return true;
    },
  });
  bindTopSitesLimit();
}
