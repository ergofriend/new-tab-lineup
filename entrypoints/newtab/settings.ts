import { refreshFaviconContrast } from './favicon-contrast';
import { setLanguage, t } from './language';
import { getRequiredElement } from './render';
import { renderSettings, switchDefaults, type SwitchId } from './settings-panel';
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

function readSetting(key: string, current: string | null = null) {
  try {
    return localStorage.getItem(key);
  } catch {
    return current;
  }
}

function watchSetting(key: string, restore: () => void) {
  window.addEventListener('storage', (event) => {
    if (event.key === key || event.key === null) restore();
  });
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

function bindPageLimit(apply: (value: PageLimit) => void, onError: () => void) {
  let pageLimit: PageLimit = 5;
  let limitRequest = 0;
  // A second choice can restore the displayed limit while the first write is pending.
  let pendingLimit: Promise<void> | undefined;
  function chooseLimit(value: string) {
    const limit = Number(value);
    if (limit !== 3 && limit !== 5 && limit !== 10) return;
    if (!pendingLimit && limit === pageLimit) return;
    const write = persistLimit(limit)
      .catch(onError)
      .finally(() => {
        if (pendingLimit === write) pendingLimit = undefined;
      });
    pendingLimit = write;
  }

  async function persistLimit(limit: PageLimit) {
    if (pendingLimit) await pendingLimit;
    const request = ++limitRequest;
    await savePageLimit(limit);
    // Extension storage may already have notified us. Local storage skips this tab.
    if (request === limitRequest) applyLimit(limit);
  }

  function applyLimit(value: PageLimit) {
    pageLimit = value;
    apply(value);
  }

  async function refreshLimit() {
    const request = ++limitRequest;
    try {
      const value = await loadPageLimit();
      if (request === limitRequest) applyLimit(value);
    } catch {
      // Keep the last committed selection on read failures.
    }
  }
  onPageLimitChanged(() => void refreshLimit());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshLimit();
  });
  void refreshLimit();

  return {
    get value() {
      return pageLimit;
    },
    chooseLimit,
  };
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
  let language = getDisplayLanguage(readSetting(languageKey));
  let theme = readTheme();
  const switches = { ...switchDefaults };
  const openTabsPanel = getRequiredElement('open-tabs-panel', HTMLElement);

  function applySwitch(id: SwitchId, enabled: boolean) {
    switches[id] = enabled;
    if (id === 'show-urls') {
      onUrlVisibilityChange();
      document.documentElement.classList.toggle('show-urls', enabled);
    } else if (id === 'show-open-tabs') openTabsPanel.hidden = !enabled;
    else dashboardGrid.classList.toggle('expand-cards', !enabled);
  }

  for (const id of ['show-open-tabs', 'card-scroll', 'show-urls'] as const) {
    const key = 'clean-new-tab:' + id;
    function restore() {
      const stored = readSetting(key, String(switches[id]));
      applySwitch(id, stored === null ? switchDefaults[id] : stored === 'true');
    }
    restore();
    watchSetting(key, () => {
      restore();
      redraw();
    });
  }

  function syncTheme() {
    theme = readTheme();
    applyTheme(theme);
    refreshFaviconContrast();
    redraw();
  }
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (theme === 'system') syncTheme();
  });
  watchSetting(themeKey, syncTheme);

  function applyLanguage() {
    setLanguage(language);
    document.documentElement.lang = language;
    document.title = t('新しいタブ', 'New Tab');
    translateLabels();
  }

  const pageLimit = bindPageLimit((value) => {
    savedList.style.setProperty('--visible-rows', String(value));
    redraw();
  }, settingsFailed);

  function redraw() {
    renderSettings(settingsDialog, {
      language,
      theme,
      limit: pageLimit.value,
      switches,
      chooseLimit: pageLimit.chooseLimit,
      chooseLanguage(value) {
        // An explicit choice overrides future browser locale changes, even if it matches today.
        if (!saveSetting(languageKey, value) || value === language) return;
        language = getDisplayLanguage(value);
        applyLanguage();
        redraw();
        onLanguageChange();
      },
      chooseTheme(value) {
        if (saveSetting(themeKey, value)) syncTheme();
      },
      toggle(id, enabled) {
        if (saveSetting('clean-new-tab:' + id, String(enabled))) applySwitch(id, enabled);
        redraw();
      },
    });
  }

  applyLanguage();
  syncTheme();
  bindTopSitesLimit();
}
