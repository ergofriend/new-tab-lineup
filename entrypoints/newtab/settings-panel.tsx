import type { ReadonlySignal } from '@preact/signals';
import { render } from 'preact';
import { displayLanguage, t, type Language } from './language';
import { SettingMenu } from './setting-menu';
import type { PageLimit } from './services/browser-data';
import type { Theme } from './theme';

type SwitchId = 'show-open-tabs' | 'card-scroll' | 'show-urls';

interface PanelOptions {
  theme: ReadonlySignal<Theme>;
  limit: ReadonlySignal<PageLimit>;
  switches: Record<SwitchId, ReadonlySignal<boolean>>;
  chooseLanguage: (value: Language) => void;
  chooseTheme: (value: Theme) => void;
  chooseLimit: (value: PageLimit) => void;
  toggle: (id: SwitchId, enabled: boolean) => boolean;
}

export function mountSettings(dialog: HTMLDialogElement, options: PanelOptions) {
  render(<SettingsPanel {...options} close={() => dialog.close()} />, dialog);
}

interface SwitchProps extends Pick<PanelOptions, 'switches' | 'toggle'> {
  id: SwitchId;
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

function SettingsPanel(options: PanelOptions & { close: () => void }) {
  const switches = { switches: options.switches, toggle: options.toggle };
  return (
    <>
      <header>
        <h2 id="settings-heading">{t('設定', 'Settings')}</h2>
        <button
          id="close-settings"
          class="settings-icon"
          type="button"
          aria-label={t('閉じる', 'Close')}
          autofocus
          onClick={options.close}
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
    </>
  );
}
