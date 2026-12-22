import { useRef } from 'preact/hooks';
import { supportsTopSitesLimit } from '@/shared/browser/history';
import { useBackdropDismiss } from '../../ui/dialogs';
import { displayLanguage, t } from '../../ui/language';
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
        aria-label={t('設定', 'Settings')}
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
          <h2 id="settings-heading">{t('設定', 'Settings')}</h2>
          <button
            id="close-settings"
            class="settings-icon"
            type="button"
            aria-label={t('閉じる', 'Close')}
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
          <h3>{t('一般', 'General')}</h3>
          <SettingMenu
            id="ui-language"
            label={t('表示言語', 'Display language')}
            selection={displayLanguage}
            choose={options.chooseLanguage}
            choices={[
              ['en', 'English', 'en'],
              ['ja', '日本語', 'ja'],
            ]}
          />
          <SettingMenu
            id="theme"
            label={t('テーマ', 'Theme')}
            selection={options.theme}
            choose={options.chooseTheme}
            choices={[
              ['system', t('システムに合わせる', 'Use system setting')],
              ['light', t('ライト', 'Light')],
              ['dark', t('ダーク', 'Dark')],
            ]}
          />
        </section>
        <section>
          <h3>{t('一覧表示', 'Lists')}</h3>
          <SettingSwitch {...switches} id="show-open-tabs" controls="open-tabs-panel">
            {t('開いているタブを表示', 'Show open tabs')}
          </SettingSwitch>
          <SettingSwitch {...switches} id="card-scroll" help="scroll-help">
            {t('カード内でスクロール', 'Scroll within cards')}
          </SettingSwitch>
          <p id="scroll-help">
            {t(
              'オフにするとタブ・サイト一覧が広がります。ブックマークフォルダーは常に個別にスクロールできます。',
              'Turn off to expand the tab and site lists. Bookmark folders always scroll independently.',
            )}
          </p>
          <SettingSwitch
            {...switches}
            id="show-urls"
            controls="dashboard-grid saved-section"
            help="urls-help"
          >
            {t('URLを表示', 'Show URLs')}
          </SettingSwitch>
          <p id="urls-help">
            {t(
              '開いているタブ、最近閉じたタブ、よく見るサイト、ブックマークフォルダーでタイトルの下にURLを表示します。',
              'Show URLs below titles in open tabs, recently closed tabs, top sites and bookmark folders.',
            )}
          </p>
        </section>
        <section>
          <h3>{t('ブックマークフォルダー', 'Bookmark folders')}</h3>
          <SettingMenu
            id="saved-limit"
            label={t('フォルダーの表示行数', 'Visible rows per folder')}
            describedBy="rows-help"
            selection={options.limit}
            choose={options.chooseLimit}
            choices={([3, 5, 10] as const).map((n) => [n, t(n + '行', n + ' rows')])}
            wrapTab
          />
          <p id="rows-help">
            {t(
              '各フォルダー内をスクロールして、すべての項目を確認できます。',
              'Scroll inside each folder to see all its items.',
            )}
          </p>
        </section>
      </dialog>
    </>
  );
}

export function TopSitesLimit({ settings }: { settings: Settings }) {
  return (
    <select
      id="top-sites-limit"
      hidden={!supportsTopSitesLimit()}
      aria-label={t('よく見るサイトの表示上限', 'Maximum frequently visited sites shown')}
      value={settings.topLimit.value}
      onChange={({ currentTarget }) => {
        if (!settings.chooseTopLimit(Number(currentTarget.value)))
          currentTarget.value = String(settings.topLimit.peek());
      }}
    >
      {topSiteLimits.map((n) => (
        <option key={n} value={n}>
          {t('最大' + n + '件', 'Up to ' + n)}
        </option>
      ))}
    </select>
  );
}
