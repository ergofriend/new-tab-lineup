import { confirmDialog } from './dialogs';
import { quantity, t } from './language';
import { getRequiredElement } from './render';
import { openEntry } from './services/browser-data';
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

  async function openFolderLinks(rootId: string, path: string, links: BookmarkBarItem[]) {
    if (bulkJob || !links.length) return;
    const job: BulkJob = { rootId };
    bulkJob = job;
    onBusyChange();
    const selected = links.slice(0, MAX_BULK_LINKS);
    let opened = 0,
      failed = 0;
    const blocked = new Set<string>();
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
      // Only issue the next group once all previous requests have settled.
      for (let i = 0; i < selected.length && !job.stopped; i += batchSize) {
        progressText.textContent =
          t('リンクを開いています', 'Opening links') + ' · ' + i + ' / ' + selected.length;
        // oxlint-disable-next-line no-await-in-loop -- bound concurrent browser requests
        await Promise.all(
          selected.slice(i, i + batchSize).map(async (link) => {
            const result = await openEntry({ kind: 'bookmark', ...link }, { openInNewTab: true });
            if (result.ok) opened++;
            else {
              failed++;
              if (result.reason === 'file-url-blocked') blocked.add(link.url);
            }
          }),
        );
        if (i + batchSize < selected.length && !job.stopped) {
          // oxlint-disable-next-line no-await-in-loop -- allow cancellation between groups
          await new Promise<void>((resolve) => window.setTimeout(resolve, 80));
        }
      }
      if (blocked.size) toasts.showFileUrls([...blocked]);
      else if (!failed) toasts.dismissFileUrls();
      const skipped = selected.length - opened - failed;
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
