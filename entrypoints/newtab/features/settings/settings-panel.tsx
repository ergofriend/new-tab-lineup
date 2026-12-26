import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { supportsTopSitesLimit } from '@/shared/browser/history';
import { languageNames, type PageMessages } from '@/shared/i18n';
import { useBackdropDismiss } from '../../ui/dialogs';
import { Icon } from '../../ui/icon';
import { displayLanguage, messages } from '../../ui/language';
import { isComposing } from '../../ui/shortcuts';
import type { DashboardRows } from './display-styles';
import { SettingMenu } from './setting-menu';
import { topSiteLimits, type Settings } from './settings-state';
import { Segments, StylePicker } from './style-picker';

interface GroupProps {
  name: keyof PageMessages['settings']['groups'];
  children: ComponentChildren;
}

function SettingsGroup({ name, children }: GroupProps) {
  const id = 'settings-' + name;
  const heading = id + '-heading';
  return (
    <div class="settings-group" id={id} role="group" aria-labelledby={heading}>
      <h3 id={heading}>{messages.value.settings.groups[name]}</h3>
      {children}
    </div>
  );
}

interface SwitchProps {
  id: string;
  label: string;
  controls: string;
  checked: boolean;
  toggle: (enabled: boolean) => boolean;
}

function SettingSwitch({ id, label, controls, checked, toggle }: SwitchProps) {
  return (
    <label class="switch-option">
      <span>{label}</span>
      <input
        type="checkbox"
        role="switch"
        id={id}
        aria-controls={controls}
        checked={checked}
        onChange={({ currentTarget }) => {
          if (!toggle(currentTarget.checked)) currentTarget.checked = checked;
        }}
      />
    </label>
  );
}

export function SettingsPanel({ settings }: { settings: Settings }) {
  const labels = messages.value.settings;
  const dashboardRows: [DashboardRows, string][] = [
    ['5', labels.fiveRows],
    ['auto', labels.autoRows],
    ['all', labels.allRows],
  ];
  const scroll = settings.folderScroll.value;
  const limit = settings.limit.value;
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const language = useRef<HTMLButtonElement>(null);
  const backdrop = useBackdropDismiss();
  const saveFailed = settings.saveFailed.value;
  useLayoutEffect(() => {
    // The pinned error header can cover the control that just failed.
    if (saveFailed) dialog.current?.querySelector(':focus')?.scrollIntoView({ block: 'nearest' });
  }, [saveFailed]);
  return (
    <>
      <button
        id="open-settings"
        class="settings-icon"
        type="button"
        aria-label={labels.title}
        ref={trigger}
        onClick={() => {
          settings.clearError();
          dialog.current?.showModal();
        }}
        aria-haspopup="dialog"
        aria-controls="settings-dialog"
      >
        <svg
          aria-hidden="true"
          width="21"
          height="21"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linejoin="round"
        >
          <path
            d="M10 2h4l.6 2.4 1.9.8 2.2-1.3 2.8 2.8-1.3 2.2.8 1.9 2 .5v3.4l-2 .5-.8 1.9 1.3 2.2-2.8 2.8-2.2-1.3-1.9.8L14 24h-4l-.6-2.4-1.9-.8-2.2 1.3-2.8-2.8 1.3-2.2-.8-1.9-2-.5v-3.4l2-.5.8-1.9-1.3-2.2 2.8-2.8 2.2 1.3 1.9-.8Z"
            transform="translate(1 0) scale(.9167)"
          />
          <circle cx="12" cy="12" r="3.5" />
        </svg>
      </button>
      <dialog
        ref={dialog}
        {...backdrop}
        closedby="any"
        id="settings-dialog"
        aria-labelledby="settings-heading"
        onKeyUp={({ key, target }) => {
          // Firefox can leave a tab stop partly clipped. Respect preventScroll on menu dismissal.
          if (key === 'Tab' && target instanceof HTMLElement)
            target.scrollIntoView({ block: 'nearest' });
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Tab' || isComposing(event)) return;
          // Menus return focus to their trigger before Tab reaches the dialog.
          const [from, to] = event.shiftKey ? [close, language] : [language, close];
          if (document.activeElement !== from.current) return;
          event.preventDefault();
          to.current?.focus();
        }}
        onClose={({ currentTarget }) => {
          if (currentTarget.open) return;
          if (document.activeElement === document.body) trigger.current?.focus();
        }}
      >
        <header>
          <h2 id="settings-heading">{labels.title}</h2>
          {saveFailed && <span role="alert">{labels.saveError}</span>}
          <button
            id="close-settings"
            ref={close}
            class="settings-icon"
            type="button"
            aria-label={messages.value.close}
            autofocus
            onClick={() => dialog.current?.close()}
          >
            <Icon name="close" />
          </button>
        </header>
        <StylePicker settings={settings} />
        <span class="sr-only" role="status" aria-atomic="true">
          {labels.layoutStatus(
            labels.styles[settings.style.value],
            dashboardRows.find(([key]) => key === settings.dashboardRows.value)?.[1] ?? '',
            labels.rows(limit),
            scroll === 'snap' ? labels.snapScroll : labels.normalScroll,
            settings.showUrls.value,
          )}
        </span>
        <SettingsGroup name="tabs">
          <SettingMenu
            id="dashboard-rows"
            label={labels.dashboardRows}
            selection={settings.dashboardRows}
            choose={settings.chooseDashboardRows}
            choices={dashboardRows}
          />
          <SettingSwitch
            id="show-open-tabs"
            label={labels.showOpenTabs}
            controls="open-tabs-panel"
            checked={settings.showOpenTabs.value}
            toggle={settings.toggleOpenTabs}
          />
        </SettingsGroup>
        <SettingsGroup name="bookmarks">
          <Segments
            id="saved-limit"
            label={labels.folderRows}
            value={limit}
            choices={([3, 5, 10] as const).map((n) => [n, labels.rows(n)])}
            choose={settings.chooseLimit}
          />
          <Segments
            id="folder-scroll"
            label={labels.folderScroll}
            value={scroll}
            choices={[
              ['snap', labels.snapScroll],
              ['normal', labels.normalScroll],
            ]}
            choose={settings.chooseFolderScroll}
          />
        </SettingsGroup>
        <SettingsGroup name="general">
          <SettingSwitch
            id="show-urls"
            label={labels.showUrls}
            controls="dashboard-grid saved-section"
            checked={settings.showUrls.value}
            toggle={settings.toggleUrls}
          />
          <SettingMenu
            id="theme"
            label={labels.theme}
            selection={settings.theme}
            choose={settings.chooseTheme}
            choices={[
              ['system', labels.system],
              ['light', labels.light],
              ['dark', labels.dark],
            ]}
          />
          <SettingMenu
            id="ui-language"
            buttonRef={language}
            label={labels.language}
            selection={displayLanguage}
            choose={settings.chooseLanguage}
            choices={[
              ['en', languageNames.en, 'en'],
              ['ja', languageNames.ja, 'ja'],
            ]}
          />
        </SettingsGroup>
      </dialog>
    </>
  );
}

export function TopSitesLimit({ settings }: { settings: Settings }) {
  const labels = messages.value.settings;
  return (
    <select
      id="top-sites-limit"
      hidden={!supportsTopSitesLimit()}
      aria-label={labels.topSitesLimit}
      value={settings.topLimit.value}
      onChange={({ currentTarget }) => {
        if (!settings.chooseTopLimit(Number(currentTarget.value)))
          currentTarget.value = String(settings.topLimit.peek());
      }}
    >
      {topSiteLimits.map((n) => (
        <option key={n} value={n}>
          {labels.upTo(n)}
        </option>
      ))}
    </select>
  );
}
