import { computed, effect, signal, type ReadonlySignal } from '@preact/signals';
import {
  resolveFolderPath,
  type BookmarkFolder,
  type BookmarkRoot,
} from '@/shared/browser/bookmarks';
import { openEntry, type OpenEntryResult } from '@/shared/browser/navigation';
import type { PageLink } from '@/shared/entries';
import { matchesQuery, tokenizeQuery } from '@/shared/search';
import { isNavigableUrl } from '@/shared/urls';
import type { Notices } from '../../ui/actions';
import { createConfirmation, ConfirmationDialog } from '../../ui/dialogs';
import { messages } from '../../ui/language';

export const MAX_BULK_LINKS = 50;
export const CONFIRM_BULK_LINKS = 10;
const batchSize = 5;

export type BulkOpen = ReturnType<typeof createBulkOpen>;

export function directLinks(folder: BookmarkFolder, query = '') {
  const tokens = tokenizeQuery(query);
  return folder.children.flatMap(({ title, url }) =>
    url && (!tokens.length || matchesQuery({ title, url }, tokens)) && isNavigableUrl(url)
      ? [{ title, url }]
      : [],
  );
}

interface Selection {
  folderIds: readonly string[];
  query: string;
  links: readonly PageLink[];
}

export function createBulkOpen(toasts: Notices, ready: ReadonlySignal<boolean>) {
  const confirmation = createConfirmation();
  const selection = signal<Selection>();
  const progress = signal<{ completed: number; total: number }>();
  const stopped = signal<'user' | 'changed'>();

  function invalidate() {
    if (!selection.peek()) return;
    stopped.value = 'changed';
    confirmation.cancel();
  }

  // A visibility refresh can start between batches. A stop must also release
  // the wait, even when the browser never finishes reading the new tree.
  function waitForValidation() {
    return new Promise<void>((resolve) => {
      effect(function () {
        if (!ready.value && !stopped.value) return;
        this.dispose();
        resolve();
      });
    });
  }

  // A tab can miss bookmark events in the background. Recheck the original
  // selection on resync, even if the user has since navigated to another folder.
  function revalidate(roots: readonly BookmarkRoot[]) {
    const active = selection.peek();
    if (!active) return;
    const [rootId, ...path] = active.folderIds;
    const root = roots.find(({ folder }) => folder.id === rootId);
    const folder = root && resolveFolderPath(root.folder, path)[path.length];
    const next = folder ? directLinks(folder, active.query) : [];
    if (
      next.length !== active.links.length ||
      next.some((link, i) => link.url !== active.links[i].url)
    )
      invalidate();
  }

  function confirmBulk(getPath: () => string, total: number, count: number, filtered: boolean) {
    return confirmation.ask(() => {
      const labels = messages.value.bulk;
      const path = getPath();
      const description =
        total > count
          ? labels.limitedDescription(path, count, total, filtered)
          : labels.description(path, count, filtered);
      return { description, confirmLabel: labels.confirm(count) };
    });
  }

  async function openFolderLinks(
    folders: readonly BookmarkFolder[],
    getPath: () => string,
    links: readonly PageLink[],
    query = '',
  ) {
    if (!ready.peek() || selection.peek() || !links.length) return;
    const folderIds = folders.map(({ id }) => id);
    selection.value = { folderIds, links, query };
    stopped.value = undefined;
    const selected = links.slice(0, MAX_BULK_LINKS);
    try {
      if (
        links.length >= CONFIRM_BULK_LINKS &&
        !(await confirmBulk(getPath, links.length, selected.length, !!query))
      ) {
        if (stopped.peek() === 'changed') toasts.showStatus((text) => text.bulk.changed);
        return;
      }
      // Promise.all preserves bookmark order even when browser calls finish out of order.
      const results: OpenEntryResult[] = [];
      while (results.length < selected.length && !stopped.peek()) {
        if (selected.length > batchSize)
          progress.value = { completed: results.length, total: selected.length };
        if (!ready.peek()) {
          // oxlint-disable-next-line no-await-in-loop -- recheck the selection before the next group
          await waitForValidation();
          continue;
        }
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
          (text) => text.bulk.summary(opened, failed, skipped),
          failed ? 'error' : 'default',
        );
      } else {
        toasts.showStatus((text) => text.bulk.opened(opened));
      }
    } finally {
      if (document.activeElement?.id === 'stop-bulk')
        (
          document.getElementById('actions-expanded') ??
          document.getElementById('actions-' + folderIds[0])
        )?.focus({ preventScroll: true });
      progress.value = undefined;
      selection.value = undefined;
    }
  }

  return {
    ready,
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
          {messages.value.bulk.opening} ·{' '}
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
          {messages.value.bulk.stop}
        </button>
      </div>
      {question && (
        <ConfirmationDialog id="bulk" question={question} disabled={!bulk.ready.value} />
      )}
    </>
  );
}
