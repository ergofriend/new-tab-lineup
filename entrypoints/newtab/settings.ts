import { refreshFaviconContrast } from './favicon-contrast';
import { setLanguage, t } from './language';
import { getRequiredElement } from './render';
import { bindSettingMenu } from './setting-menu';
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

function bindPageLimit(
  dialog: HTMLDialogElement,
  close: HTMLButtonElement,
  savedList: HTMLElement,
  onError: () => void,
) {
  let pageLimit: PageLimit = 5;
  let limitRequest = 0;
  // A second choice can restore the displayed limit while the first write is pending.
  let pendingLimit: Promise<void> | undefined;
  // Forward Tab from the last menu wraps to the first control in the dialog.
  const showPageLimit = bindSettingMenu(dialog, 'saved-limit', chooseLimit, close);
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
    savedList.style.setProperty('--visible-rows', String(value));
    showPageLimit(String(value));
  }

  async function refreshLimit() {
    const request = ++limitRequest;
    try {
      const value = await loadPageLimit();
      if (request === limitRequest) applyLimit(value);
    } catch {
      showPageLimit(String(pageLimit));
    }
  }
  onPageLimitChanged(() => void refreshLimit());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshLimit();
  });
  void refreshLimit();

  return () => showPageLimit(String(pageLimit));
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
  const closeSettings = getRequiredElement('close-settings', HTMLButtonElement);
  closeSettings.addEventListener('click', () => settingsDialog.close());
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

  function bindDashboardSwitch(id: string, apply: (enabled: boolean) => void) {
    const control = getRequiredElement(id, HTMLInputElement);
    const key = 'clean-new-tab:' + id;
    let enabled = control.defaultChecked;
    function restore() {
      const stored = readSetting(key, String(enabled));
      enabled = stored === null ? control.defaultChecked : stored === 'true';
      control.checked = enabled;
      apply(enabled);
    }
    restore();
    control.addEventListener('change', () => {
      if (!saveSetting(key, String(control.checked))) {
        control.checked = enabled;
        return;
      }
      enabled = control.checked;
      apply(enabled);
    });
    watchSetting(key, restore);
  }
  function bindDashboardSwitches() {
    const openTabsPanel = getRequiredElement('open-tabs-panel', HTMLElement);
    bindDashboardSwitch('show-urls', (enabled) => {
      onUrlVisibilityChange();
      document.documentElement.classList.toggle('show-urls', enabled);
    });
    bindDashboardSwitch('show-open-tabs', (enabled) => {
      openTabsPanel.hidden = !enabled;
    });
    bindDashboardSwitch('card-scroll', (enabled) => {
      dashboardGrid.classList.toggle('expand-cards', !enabled);
    });
  }

  const showTheme = bindSettingMenu(settingsDialog, 'theme', (value) => {
    if (saveSetting(themeKey, value)) syncTheme();
  });
  function syncTheme() {
    const preference = readTheme();
    showTheme(preference);
    applyTheme(preference);
    refreshFaviconContrast();
  }
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (readTheme() === 'system') syncTheme();
  });
  watchSetting(themeKey, syncTheme);

  const redrawLimit = bindPageLimit(settingsDialog, closeSettings, savedList, settingsFailed);
  const languageKey = 'clean-new-tab:language';
  function applyLanguage(value: string | null) {
    const language = getDisplayLanguage(value);
    setLanguage(language);
    showLanguage(language);
    document.documentElement.lang = language;
    document.title = t('新しいタブ', 'New Tab');
    translateLabels();
    showTheme(readTheme());
    redrawLimit();
  }
  const showLanguage = bindSettingMenu(settingsDialog, 'ui-language', (value) => {
    // An explicit choice overrides future browser locale changes, even if it matches today.
    if (!saveSetting(languageKey, value) || value === document.documentElement.lang) return;
    applyLanguage(value);
    onLanguageChange();
  });

  applyLanguage(readSetting(languageKey));
  syncTheme();
  bindDashboardSwitches();
  bindTopSitesLimit();
}
