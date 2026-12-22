import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { isFolder, resolveFolderPath, type BookmarkRoot } from '@/shared/browser/bookmarks';
import type { OpenEntry } from '../../ui/actions';
import { revealFocus } from '../../ui/dom';
import { folderName, quantity, t } from '../../ui/language';
import { isComposing } from '../../ui/shortcuts';
import { BookmarkIcon } from './bookmark-icon';
import { BookmarkMembers, type FolderEntry } from './bookmark-members';
import { CONFIRM_BULK_LINKS, MAX_BULK_LINKS, directLinks, type BulkOpen } from './bulk-open';

interface CardProps {
  root: BookmarkRoot;
  open: OpenEntry;
  unavailable: boolean;
  bulk: BulkOpen;
  showPath: (path: string) => void;
}

function bulkLabel(count: number) {
  return count > MAX_BULK_LINKS
    ? t(
        '直下の先頭' + MAX_BULK_LINKS + '件を開く（全' + count + '件）',
        'Open first ' + MAX_BULK_LINKS + ' of ' + count + ' direct links',
      )
    : t('直下のリンクを開く（' + count + '件）', 'Open direct links (' + count + ')');
}

interface Step {
  childId: string;
  parentScroll: number;
}

function folderContents(root: BookmarkRoot, steps: readonly Step[]) {
  const folders = resolveFolderPath(
    root.folder,
    steps.map(({ childId }) => childId),
  );
  const folder = folders[folders.length - 1];
  const entries = folder.children.filter(
    (node): node is FolderEntry => !!node.url || isFolder(node),
  );
  return { folders, folder, entries, links: directLinks(folder) };
}

export function BookmarkCard({ root, open, unavailable, bulk, showPath }: CardProps) {
  const id = root.folder.id;
  const list = useRef<HTMLUListElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [steps, setSteps] = useState<readonly Step[]>([]);
  const pending = useRef<{ target?: string; scroll: number } | null>(null);
  // A new read can reuse a folder object whose children changed in place.
  const { folders, folder, entries, links } = useMemo(
    () => folderContents(root, steps),
    [root, steps],
  );
  const depth = folders.length - 1;
  const name = folderName(folder.title);
  const path = [root.source, ...folders.map(({ title }) => folderName(title))]
    .filter((part) => part.trim())
    .join(' / ');

  const enter = useCallback(
    (childId: string) => {
      const parentScroll = list.current?.scrollTop ?? 0;
      pending.current = { target: 'back-' + id, scroll: 0 };
      setSteps((previous) => [...previous, { childId, parentScroll }]);
    },
    [id],
  );

  function back() {
    const step = steps[depth - 1];
    if (!step) return;
    pending.current = { target: 'child-' + step.childId, scroll: step.parentScroll };
    setSteps(steps.slice(0, depth - 1));
  }

  const restore = useCallback(() => {
    const next = pending.current;
    const members = list.current;
    if (!next || !members) return;
    const target = next.target ? document.getElementById(next.target) : null;
    if (members.hasAttribute('aria-busy') && (next.scroll || !target)) {
      // A target near the end may not exist until later animation frames.
      if (next.target) heading.current?.focus({ preventScroll: true });
      return;
    }
    pending.current = null;
    members.scrollTop = next.scroll;
    const focus = target ?? heading.current;
    if (next.target && focus) revealFocus(focus);
  }, []);

  useLayoutEffect(() => {
    if (depth < steps.length) {
      // A background refresh must not move focus away from another control.
      pending.current = { scroll: steps[depth].parentScroll };
      setSteps(steps.slice(0, depth));
    }
    restore();
  }, [depth, steps, restore]);

  const onRowsReady = useCallback(() => {
    // Do not take focus back if the user left while the remaining rows loaded.
    if (pending.current?.target && heading.current !== document.activeElement)
      pending.current = null;
    restore();
  }, [restore]);

  const action = bulkLabel(links.length);
  const busy = bulk.busy.value;
  return (
    <div
      class="saved-folder"
      role="group"
      data-folder-id={id}
      aria-label={path}
      onKeyDown={(event) => {
        if (!depth || event.defaultPrevented || isComposing(event)) return;
        if (event.key === 'Escape' || event.key === 'ArrowLeft') {
          event.preventDefault();
          back();
        }
      }}
    >
      <div class="saved-row">
        {depth > 0 && (
          <button
            id={'back-' + id}
            class="btn-ghost folder-back"
            aria-label={t('親フォルダーに戻る', 'Back to parent folder')}
            onClick={back}
          >
            <BookmarkIcon name="back" />
          </button>
        )}
        <h3
          class="category-title"
          ref={heading}
          id={'heading-' + id}
          tabIndex={0}
          aria-label={name}
          aria-describedby={'page-count-' + id + ' path-' + id}
        >
          {!depth && <BookmarkIcon name="folder" />}
          <span class="category-name">{name}</span>
          <span class="count" id={'page-count-' + id}>
            {quantity(entries.length, '件', 'item')}
          </span>
        </h3>
        <span class="folder-path" id={'path-' + id}>
          {path}
        </span>
        <button
          id={'info-' + id}
          class="btn-ghost folder-info"
          aria-label={t('フォルダーの場所を表示', 'Show folder path')}
          aria-haspopup="dialog"
          onClick={() => showPath(path)}
        >
          <BookmarkIcon name="info" />
        </button>
        <button
          id={'open-all-' + id}
          class="btn-ghost open-all-btn"
          data-empty={!links.length}
          disabled={unavailable || !links.length}
          aria-disabled={unavailable || !links.length || busy}
          aria-label={name + ' · ' + action}
          aria-haspopup={links.length >= CONFIRM_BULK_LINKS ? 'dialog' : undefined}
          onClick={() => {
            if (!unavailable) void bulk.open(folders, path, links);
          }}
        >
          <BookmarkIcon name="open" />
          <span>{action}</span>
        </button>
      </div>
      <BookmarkMembers
        key={folder.id}
        id={id}
        list={list}
        entries={entries}
        open={open}
        enter={enter}
        onRowsReady={onRowsReady}
      />
    </div>
  );
}

export function FolderPlaceholder({ unavailable }: { unavailable: boolean }) {
  return (
    <div class="saved-empty-card">
      <BookmarkIcon name="folder" />
      <p class="saved-empty-title">
        {unavailable
          ? t('ブックマークを読み込めませんでした', 'Could not load bookmarks')
          : t('ブックマークフォルダーはありません', 'No bookmark folders yet')}
      </p>
      <p class="saved-empty-desc">
        {unavailable
          ? t(
              'ブラウザのブックマーク権限を確認してください。',
              'Check bookmark permissions in your browser.',
            )
          : t(
              'ブラウザでフォルダーを作成すると、ここに表示されます。',
              'Folders you create in your browser appear here.',
            )}
      </p>
    </div>
  );
}
