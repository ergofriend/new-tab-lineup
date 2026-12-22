import { confirmDialog } from './dialogs';
import { quantity, t } from './language';
import { getRequiredElement } from './render';
import { openEntry, type OpenEntryResult } from './services/browser-data';
import type { Toaster } from './toaster';
import type { BookmarkBarItem } from './types';

interface BulkJob {
  rootId: string;
  stopped?: 'user' | 'changed';
}

export const MAX_BULK_LINKS = 50;
export const CONFIRM_BULK_LINKS = 10;
const batchSize = 5;

export function bindBulkOpen(toasts: Toaster, onBusyChange: () => void) {
  const bulkDialog = getRequiredElement('bulk-dialog', HTMLDialogElement);
  const progress = getRequiredElement('bulk-progress', HTMLElement);
  const progressText = getRequiredElement('bulk-count', HTMLElement);
  const stopBulk = getRequiredElement('stop-bulk', HTMLButtonElement);
  let bulkJob: BulkJob | undefined;

  function invalidateBulk() {
    if (!bulkJob) return;
    bulkJob.stopped = 'changed';
    if (bulkDialog.open) bulkDialog.close('cancel');
  }
  stopBulk.addEventListener('click', () => {
    if (bulkJob) bulkJob.stopped = 'user';
    stopBulk.disabled = true;
  });

  function confirmBulk(path: string, total: number, count: number) {
    const description = getRequiredElement('bulk-description', HTMLElement);
    description.textContent =
      total > count
        ? t(
            `「${path}」直下のリンク全${total}件のうち、先頭の1〜${count}件だけを開きます。残りは開きません。`,
            `Only links 1–${count} of ${total} directly in “${path}” will open. The rest will stay closed.`,
          )
        : t(
            `「${path}」直下のリンク${count}件を開きます。子フォルダーは含みません。`,
            `Open all ${count} links directly in “${path}”, excluding subfolders.`,
          );
    getRequiredElement('confirm-bulk', HTMLButtonElement).textContent = t(
      count + '件を開く',
      'Open ' + count + ' links',
    );
    return confirmDialog(bulkDialog, 'open');
  }

  async function openFolderLinks(rootId: string, path: string, links: readonly BookmarkBarItem[]) {
    if (bulkJob || !links.length) return;
    const job: BulkJob = { rootId };
    bulkJob = job;
    onBusyChange();
    const selected = links.slice(0, MAX_BULK_LINKS);
    try {
      if (
        links.length >= CONFIRM_BULK_LINKS &&
        !(await confirmBulk(path, links.length, selected.length))
      ) {
        if (job.stopped === 'changed')
          toasts.showStatus(
            'ブックマークが更新されたため、操作を中止しました',
            'Bookmarks changed. Opening canceled.',
          );
        return;
      }
      progress.hidden = selected.length <= batchSize;
      stopBulk.disabled = false;
      // Promise.all preserves bookmark order even when browser calls finish out of order.
      const results: OpenEntryResult[] = [];
      while (results.length < selected.length && !job.stopped) {
        progressText.textContent =
          t('リンクを開いています', 'Opening links') +
          ' · ' +
          results.length +
          ' / ' +
          selected.length;
        const batch = selected.slice(results.length, results.length + batchSize);
        // oxlint-disable-next-line no-await-in-loop -- bound concurrent browser requests
        const completed = await Promise.all(
          batch.map((link) => openEntry({ kind: 'bookmark', ...link }, { openInNewTab: true })),
        );
        results.push(...completed);
        if (results.length < selected.length && !job.stopped) {
          // oxlint-disable-next-line no-await-in-loop -- allow cancellation between groups
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, 80);
          });
        }
      }
      const blocked = new Set<string>();
      for (const [index, result] of results.entries()) {
        if (!result.ok && result.reason === 'file-url-blocked') blocked.add(selected[index].url);
      }
      const failed = results.filter((result) => !result.ok).length;
      const opened = results.length - failed;
      const skipped = selected.length - results.length;
      if (blocked.size) toasts.showFileUrls([...blocked]);
      else if (!failed) toasts.dismissFileUrls();
      if (skipped || failed) {
        toasts.showStatus(
          '開いたリンク ' + opened + '件、失敗 ' + failed + '件、未実行 ' + skipped + '件',
          'Opened ' + opened + ' · Failed ' + failed + ' · Skipped ' + skipped,
          failed ? 'error' : 'default',
        );
      } else
        toasts.showStatus(
          opened + '件のタブを開きました',
          'Opened ' + quantity(opened, '件', 'tab'),
        );
    } finally {
      const restore = progress.contains(document.activeElement);
      progress.hidden = true;
      bulkJob = undefined;
      onBusyChange();
      if (restore) document.getElementById('heading-' + rootId)?.focus({ preventScroll: true });
    }
  }

  return {
    get activeFolderId() {
      return bulkJob?.rootId;
    },
    invalidate: invalidateBulk,
    open: openFolderLinks,
  };
}
