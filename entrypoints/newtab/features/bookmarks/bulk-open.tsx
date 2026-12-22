import { computed, signal } from '@preact/signals';
import {
  resolveFolderPath,
  type BookmarkFolder,
  type BookmarkRoot,
} from '@/shared/browser/bookmarks';
import { openEntry, type OpenEntryResult } from '@/shared/browser/navigation';
import type { PageLink } from '@/shared/entries';
import { isNavigableUrl } from '@/shared/urls';
import type { Notices } from '../../ui/actions';
import { createConfirmation, ConfirmationDialog } from '../../ui/dialogs';
import { t } from '../../ui/language';

export const MAX_BULK_LINKS = 50;
export const CONFIRM_BULK_LINKS = 10;
const batchSize = 5;

export type BulkOpen = ReturnType<typeof createBulkOpen>;

export function directLinks(folder: BookmarkFolder) {
  return folder.children.flatMap(({ title, url }) =>
    url && isNavigableUrl(url) ? [{ title, url }] : [],
  );
}

interface Selection {
  folderIds: readonly string[];
  links: readonly PageLink[];
}

export function createBulkOpen(toasts: Notices) {
  const confirmation = createConfirmation();
  const selection = signal<Selection>();
  const progress = signal<{ completed: number; total: number }>();
  const stopped = signal<'user' | 'changed'>();

  function invalidate() {
    if (!selection.peek()) return;
    stopped.value = 'changed';
    confirmation.cancel();
  }

  // A tab can miss bookmark events in the background. Recheck the original
  // selection on resync, even if the user has since navigated to another folder.
  function revalidate(roots: readonly BookmarkRoot[]) {
    const active = selection.peek();
    if (!active) return;
    const [rootId, ...path] = active.folderIds;
    const root = roots.find(({ folder }) => folder.id === rootId);
    const folder = root && resolveFolderPath(root.folder, path)[path.length];
    const next = folder ? directLinks(folder) : [];
    if (
      next.length !== active.links.length ||
      next.some((link, i) => link.url !== active.links[i].url)
    )
      invalidate();
  }

  function confirmBulk(path: string, total: number, count: number) {
    const description =
      total > count
        ? t(
            `「${path}」直下のリンク全${total}件のうち、先頭の1〜${count}件だけを開きます。残りは開きません。`,
            `Only links 1–${count} of ${total} directly in “${path}” will open. The rest will stay closed.`,
          )
        : t(
            `「${path}」直下のリンク${count}件を開きます。子フォルダーは含みません。`,
            `Open all ${count} links directly in “${path}”, excluding subfolders.`,
          );
    const label = t(count + '件を開く', 'Open ' + count + ' links');
    return confirmation.ask(description, label);
  }

  async function openFolderLinks(
    folders: readonly BookmarkFolder[],
    path: string,
    links: readonly PageLink[],
  ) {
    if (selection.peek() || !links.length) return;
    const folderIds = folders.map(({ id }) => id);
    selection.value = { folderIds, links };
    stopped.value = undefined;
    const selected = links.slice(0, MAX_BULK_LINKS);
    try {
      if (
        links.length >= CONFIRM_BULK_LINKS &&
        !(await confirmBulk(path, links.length, selected.length))
      ) {
        if (stopped.peek() === 'changed')
          toasts.showStatus(
            'ブックマークが更新されたため、操作を中止しました',
            'Bookmarks changed. Opening canceled.',
          );
        return;
      }
      // Promise.all preserves bookmark order even when browser calls finish out of order.
      const results: OpenEntryResult[] = [];
      while (results.length < selected.length && !stopped.peek()) {
        if (selected.length > batchSize)
          progress.value = { completed: results.length, total: selected.length };
        const batch = selected.slice(results.length, results.length + batchSize);
        // oxlint-disable-next-line no-await-in-loop -- bound concurrent browser requests
        const completed = await Promise.all(
          batch.map((link) => openEntry({ kind: 'bookmark', ...link }, { openInNewTab: true })),
        );
        results.push(...completed);
        if (results.length < selected.length && !stopped.peek()) {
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
          opened === 1 ? 'Opened 1 tab' : 'Opened ' + opened + ' tabs',
        );
    } finally {
      if (document.activeElement?.id === 'stop-bulk')
        document.getElementById('heading-' + folderIds[0])?.focus({ preventScroll: true });
      progress.value = undefined;
      selection.value = undefined;
    }
  }

  return {
    busy: computed(() => !!selection.value),
    progress,
    stopped,
    question: confirmation.question,
    stop: () => {
      stopped.value = 'user';
    },
    invalidate,
    revalidate,
    open: openFolderLinks,
  };
}

export function BulkControls({ bulk }: { bulk: BulkOpen }) {
  const progress = bulk.progress.value;
  const question = bulk.question.value;
  return (
    <>
      <div id="bulk-progress" class="folder-notice" hidden={!progress}>
        <span role="status" id="bulk-count">
          {t('リンクを開いています', 'Opening links')} ·{' '}
          <span id="bulk-progress-value">
            {progress && progress.completed + ' / ' + progress.total}
          </span>
        </span>
        <button
          id="stop-bulk"
          class="btn-secondary"
          disabled={!!bulk.stopped.value}
          onClick={bulk.stop}
        >
          {t('残りを中止', 'Stop opening links')}
        </button>
      </div>
      {question && <ConfirmationDialog id="bulk" question={question} />}
    </>
  );
}
