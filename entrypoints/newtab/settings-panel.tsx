import { render } from 'preact';
import { t, type Language } from './language';
import { SettingMenu } from './setting-menu';
import type { PageLimit } from './services/browser-data';
import type { Theme } from './theme';

export const switchDefaults = { 'show-open-tabs': true, 'card-scroll': true, 'show-urls': false };
export type SwitchId = keyof typeof switchDefaults;

interface PanelOptions {
  language: Language;
  theme: Theme;
  limit: PageLimit;
  switches: typeof switchDefaults;
  chooseLanguage: (value: string) => void;
  chooseTheme: (value: string) => void;
  chooseLimit: (value: string) => void;
  toggle: (id: SwitchId, enabled: boolean) => void;
}

export function renderSettings(dialog: HTMLDialogElement, options: PanelOptions) {
  function toggle(id: SwitchId, label: string, controls?: string, help?: string) {
    return (
      <label class="switch-option">
        <span>{label}</span>
        <input
          type="checkbox"
          role="switch"
          id={id}
          aria-controls={controls}
          aria-describedby={help}
          checked={options.switches[id]}
          onChange={(event) => options.toggle(id, event.currentTarget.checked)}
        />
      </label>
    );
  }

  render(
    <>
      <header>
        <h2 id="settings-heading">{t('設定', 'Settings')}</h2>
        <button
          id="close-settings"
          class="settings-icon"
          type="button"
          aria-label={t('閉じる', 'Close')}
          autofocus
          onClick={() => dialog.close()}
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
          value={options.language}
          choose={options.chooseLanguage}
          choices={[
            ['en', 'English', 'en'],
            ['ja', '日本語', 'ja'],
          ]}
        />
        <SettingMenu
          id="theme"
          label={t('テーマ', 'Theme')}
          value={options.theme}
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
        {toggle('show-open-tabs', t('開いているタブを表示', 'Show open tabs'), 'open-tabs-panel')}
        {toggle(
          'card-scroll',
          t('カード内でスクロール', 'Scroll within cards'),
          undefined,
          'scroll-help',
        )}
        <p id="scroll-help">
          {t(
            'オフにするとタブ・サイト一覧が広がります。ブックマークフォルダーは常に個別にスクロールできます。',
            'Turn off to expand the tab and site lists. Bookmark folders always scroll independently.',
          )}
        </p>
        {toggle(
          'show-urls',
          t('URLを表示', 'Show URLs'),
          'dashboard-grid saved-section',
          'urls-help',
        )}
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
          value={String(options.limit)}
          choose={options.chooseLimit}
          choices={[3, 5, 10].map((n) => [String(n), t(n + '行', n + ' rows')])}
          wrapTab
        />
        <p id="rows-help">
          {t(
            '各フォルダー内をスクロールして、すべての項目を確認できます。',
            'Scroll inside each folder to see all its items.',
          )}
        </p>
      </section>
    </>,
    dialog,
  );
}
