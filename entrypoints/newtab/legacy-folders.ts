import { effect, signal } from '@preact/signals';
import { browser } from 'wxt/browser';
import { confirmDialog } from './dialogs';
import { t } from './language';
import { getRequiredElement, legacyLabel, renderLegacyFolders } from './render';
import { createRequestGuard } from './scheduling';
import { deleteLegacyFolder, loadLegacyFolders, type LegacyFolder } from './services/browser-data';
import type { Toaster } from './toaster';

export function bindLegacyFolders(showStatus: Toaster['showStatus'], fallback: HTMLButtonElement) {
  const legacyNotice = getRequiredElement('legacy-notice', HTMLElement);
  const legacyList = getRequiredElement('legacy-list', HTMLElement);
  const legacyDialog = getRequiredElement('legacy-dialog', HTMLDialogElement);
  const reads = createRequestGuard();
  const saved = signal<readonly LegacyFolder[]>();
  let phase: 'confirming' | 'deleting' | undefined;

  // Translating a list does not require another read of either storage area.
  effect(() => {
    const folders = saved.value;
    if (!folders) return;
    legacyNotice.hidden = folders.length === 0;
    getRequiredElement('legacy-count', HTMLElement).textContent = String(folders.length);
    renderLegacyFolders(legacyList, folders, (folder, index) => void requestDelete(folder, index));
  });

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
    getRequiredElement('legacy-description', HTMLElement).textContent =
      t(
        `「${name}」（${detail}）とその中身だけをこの端末から完全に削除します。ブラウザのブックマークには影響しません。元に戻せません。`,
        `Only “${name}” (${detail}) and its contents will be permanently deleted from this device. Browser bookmarks are unaffected. This cannot be undone.`,
      ) +
      (folder.incomplete
        ? t(' 読み取れないデータも削除されます。', ' Unreadable data will also be deleted.')
        : '');
    if (!(await confirmDialog(legacyDialog, 'delete'))) {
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
      const restore =
        legacyList.contains(document.activeElement) || document.activeElement === document.body;
      await refreshLegacy();
      if (restore && document.activeElement === document.body) {
        const rows = legacyList.querySelectorAll<HTMLElement>('summary');
        (rows[Math.min(index, rows.length - 1)] ?? fallback).focus();
      }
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

  return refreshLegacy;
}
