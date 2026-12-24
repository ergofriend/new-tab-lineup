import { useRef } from 'preact/hooks';
import { supportsTopSitesLimit } from '@/shared/browser/history';
import { languageNames } from '@/shared/i18n';
import { useBackdropDismiss } from '../../ui/dialogs';
import { displayLanguage, messages } from '../../ui/language';
import { SettingMenu } from './setting-menu';
import { topSiteLimits, type Settings } from './settings-state';

interface SwitchProps extends Pick<Settings, 'switches' | 'toggle'> {
  id: keyof Settings['switches'];
  children: string;
  controls?: string;
  help?: string;
}

function SettingSwitch({ id, children, controls, help, switches, toggle }: SwitchProps) {
  const checked = switches[id];
  return (
    <label class="switch-option">
      <span>{children}</span>
      <input
        type="checkbox"
        role="switch"
        id={id}
        aria-controls={controls}
        aria-describedby={help}
        checked={checked.value}
        onChange={({ currentTarget }) => {
          // The native checkbox already flipped. A failed write leaves the signal unchanged.
          if (!toggle(id, currentTarget.checked)) currentTarget.checked = checked.peek();
        }}
      />
    </label>
  );
}

export function SettingsPanel({ settings: options }: { settings: Settings }) {
  const labels = messages.value.settings;
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const backdrop = useBackdropDismiss();
  const switches = { switches: options.switches, toggle: options.toggle };
  return (
    <>
      <button
        id="open-settings"
        class="settings-icon"
        type="button"
        aria-label={labels.title}
        ref={trigger}
        onClick={() => dialog.current?.showModal()}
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
        onClose={({ currentTarget }) => {
          if (!currentTarget.open && document.activeElement === document.body)
            trigger.current?.focus();
        }}
      >
        <header>
          <h2 id="settings-heading">{labels.title}</h2>
          <button
            id="close-settings"
            class="settings-icon"
            type="button"
            aria-label={messages.value.close}
            autofocus
            onClick={() => dialog.current?.close()}
          >
            <svg
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
            >
              <path d="M5 5l14 14M19 5 5 19" />
            </svg>
          </button>
        </header>
        <section>
          <h3>{labels.general}</h3>
          <SettingMenu
            id="ui-language"
            label={labels.language}
            selection={displayLanguage}
            choose={options.chooseLanguage}
            choices={[
              ['en', languageNames.en, 'en'],
              ['ja', languageNames.ja, 'ja'],
            ]}
          />
          <SettingMenu
            id="theme"
            label={labels.theme}
            selection={options.theme}
            choose={options.chooseTheme}
            choices={[
              ['system', labels.system],
              ['light', labels.light],
              ['dark', labels.dark],
            ]}
          />
        </section>
        <section>
          <h3>{labels.lists}</h3>
          <SettingSwitch {...switches} id="show-open-tabs" controls="open-tabs-panel">
            {labels.showOpenTabs}
          </SettingSwitch>
          <SettingSwitch {...switches} id="card-scroll" help="scroll-help">
            {labels.scrollCards}
          </SettingSwitch>
          <p id="scroll-help">{labels.scrollHelp}</p>
          <SettingSwitch
            {...switches}
            id="show-urls"
            controls="dashboard-grid saved-section"
            help="urls-help"
          >
            {labels.showUrls}
          </SettingSwitch>
          <p id="urls-help">{labels.urlsHelp}</p>
        </section>
        <section>
          <h3>{messages.value.bookmarks.heading}</h3>
          <SettingMenu
            id="saved-limit"
            label={labels.folderRows}
            selection={options.limit}
            choose={options.chooseLimit}
            choices={([3, 5, 10] as const).map((n) => [n, labels.rows(n)])}
          />
          <SettingMenu
            id="folder-scroll"
            label={labels.folderScroll}
            describedBy="folder-scroll-help"
            selection={options.folderScroll}
            choose={options.chooseFolderScroll}
            choices={[
              ['normal', labels.normalScroll],
              ['snap', labels.snapScroll],
            ]}
            wrapTab
          />
          <p id="folder-scroll-help">{labels.folderScrollHelp}</p>
        </section>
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
