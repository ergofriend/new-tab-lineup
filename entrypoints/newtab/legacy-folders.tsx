import { signal } from '@preact/signals';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { createConfirmation, ConfirmationDialog } from './dialogs';
import { quantity, t } from './language';
import { createRequestGuard } from './scheduling';
import {
  deleteLegacyFolder,
  isHttpUrl,
  isNavigableUrl,
  loadLegacyFolders,
  type LegacyFolder,
} from './services/browser-data';
import type { Toaster } from './toaster';

function legacyLabel(folder: LegacyFolder, index: number) {
  const source =
    folder.source === 'web'
      ? t('ローカル保存', 'Local storage')
      : t('拡張機能', 'Extension storage');
  const name = folder.name || t('名前のないフォルダー', 'Unnamed folder');
  return {
    name,
    detail: source + ' #' + (index + 1) + ' · ' + quantity(folder.tabs.length, '件', 'link'),
  };
}

export function createLegacyFolders(showStatus: Toaster['showStatus']) {
  const confirmation = createConfirmation();
  const reads = createRequestGuard();
  const saved = signal<readonly LegacyFolder[]>([]);
  const restore = signal<number>();
  let phase: 'confirming' | 'deleting' | undefined;

  async function refreshLegacy() {
    const isCurrent = reads.begin();
    const { folders, failed } = await loadLegacyFolders();
    if (!isCurrent()) return;
    if (failed)
      showStatus(
        '一部の旧フォルダーを読み込めませんでした。再読み込みしてください。',
        'Some saved folders could not be loaded. Reload to retry.',
        'error',
      );
    saved.value = folders;
  }

  async function requestDelete(folder: LegacyFolder, index: number) {
    if (phase) return;
    phase = 'confirming';
    const { name, detail } = legacyLabel(folder, index);
    const description =
      t(
        `「${name}」（${detail}）とその中身だけをこの端末から完全に削除します。ブラウザのブックマークには影響しません。元に戻せません。`,
        `Only “${name}” (${detail}) and its contents will be permanently deleted from this device. Browser bookmarks are unaffected. This cannot be undone.`,
      ) +
      (folder.incomplete
        ? t(' 読み取れないデータも削除されます。', ' Unreadable data will also be deleted.')
        : '');
    if (!(await confirmation.ask(description, t('完全に削除', 'Permanently delete')))) {
      phase = undefined;
      return;
    }
    phase = 'deleting';
    try {
      await deleteLegacyFolder(folder);
      showStatus('旧フォルダーを削除しました', 'Saved folder deleted');
    } catch {
      showStatus(
        '削除できませんでした。内容を確認してから再試行してください。',
        'Could not delete the folder. Check its contents and try again.',
        'error',
      );
    } finally {
      phase = undefined;
      const inList =
        document.activeElement?.closest('#legacy-list') || document.activeElement === document.body;
      await refreshLegacy();
      if (inList) restore.value = index;
    }
  }
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key.startsWith('clean-new-tab:saved-category:'))
      void refreshLegacy();
  });
  browser.storage?.onChanged?.addListener((changes, area) => {
    if (
      phase !== 'deleting' &&
      area === 'local' &&
      Object.keys(changes).some((key) => key.startsWith('saved-category:'))
    )
      void refreshLegacy();
  });

  void refreshLegacy();
  return { saved, restore, requestDelete, question: confirmation.question };
}

type Legacy = ReturnType<typeof createLegacyFolders>;

function SavedFolder({
  folder,
  index,
  onDelete,
}: {
  folder: LegacyFolder;
  index: number;
  onDelete: Legacy['requestDelete'];
}) {
  const { name, detail } = legacyLabel(folder, index);
  const action = t('このフォルダーを削除', 'Delete this folder');
  return (
    <details data-key={folder.source + ':' + folder.id}>
      <summary>
        <span>{name}</span>
        <small>{detail}</small>
      </summary>
      <ul>
        {folder.tabs.map((tab, i) => (
          <li key={i}>
            <span>{tab.title.trim() || tab.url}</span>
            {isHttpUrl(tab.url) && isNavigableUrl(tab.url) ? (
              <a href={tab.url}>{tab.url}</a>
            ) : (
              <span>{tab.url}</span>
            )}
          </li>
        ))}
        {(!folder.tabs.length || folder.incomplete) && (
          <li>
            {folder.incomplete
              ? t('読み取れないデータがあります。', 'Some data could not be read.')
              : t('リンクはありません', 'No links')}
          </li>
        )}
      </ul>
      <button
        class="btn-secondary legacy-delete"
        aria-label={action + ' · ' + name + ' · ' + detail}
        aria-haspopup="dialog"
        onClick={() => void onDelete(folder, index)}
      >
        {action}
      </button>
    </details>
  );
}

export function LegacyFolders({ legacy }: { legacy: Legacy }) {
  const list = useRef<HTMLDivElement>(null);
  const folders = legacy.saved.value;
  const question = legacy.question.value;
  const restore = legacy.restore.value;
  useLayoutEffect(() => {
    if (restore === undefined) return;
    legacy.restore.value = undefined;
    if (document.activeElement !== document.body) return;
    const rows = list.current?.querySelectorAll('summary');
    const next = rows?.[Math.min(restore, rows.length - 1)];
    (
      next ??
      document.getElementById(import.meta.env.FIREFOX ? 'open-settings' : 'manage-bookmarks')
    )?.focus();
  }, [restore]);

  return (
    <>
      <details id="legacy-notice" hidden={!folders.length}>
        <summary>
          <span>{t('以前保存したフォルダー', 'Previously saved folders')}</span>
          <span id="legacy-count" class="count">
            {folders.length}
          </span>
        </summary>
        <p>
          {t(
            'この端末に保存された旧フォルダーです。ブラウザのブックマークとは別に管理されています。',
            'These folders are stored on this device, separately from browser bookmarks.',
          )}
        </p>
        <div id="legacy-list" ref={list}>
          {folders.map((folder, index) => (
            <SavedFolder
              key={folder.source + ':' + folder.id}
              folder={folder}
              index={index}
              onDelete={legacy.requestDelete}
            />
          ))}
        </div>
      </details>
      {question && <ConfirmationDialog id="legacy" question={question} />}
    </>
  );
}
