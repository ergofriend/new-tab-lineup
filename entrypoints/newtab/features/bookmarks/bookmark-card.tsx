import type { TargetedMouseEvent } from 'preact';
import { useMemo, useRef } from 'preact/hooks';
import type { BookmarkRoot } from '@/shared/browser/bookmarks';
import type { OpenEntry } from '../../ui/actions';
import { folderName, messages } from '../../ui/language';
import { BookmarkIcon } from './bookmark-icon';
import { BookmarkMembers } from './bookmark-members';
import type { FolderExpansion } from './bookmark-state';
import type { BulkOpen } from './bulk-open';
import { FolderActions } from './folder-actions';
import { folderEntries, folderPath } from './use-folder';

interface CardProps {
  expand: (view: FolderExpansion) => void;
  root: BookmarkRoot;
  open: OpenEntry;
  bulk: BulkOpen;
}

// Only the card surface opens the root. Rows, menu controls and native
// scrollbar interactions own their clicks, even if they bubble to the card.
function isCardSpace(event: PointerEvent) {
  const { target } = event;
  if (!(target instanceof HTMLElement)) return false;
  // Padding and row gaps belong to the card. clientWidth excludes the scrollbar.
  if (target.matches('.saved-members'))
    return event.offsetX >= 0 && event.offsetX < target.clientWidth;
  return target.matches(
    '.saved-folder, .saved-row, .folder-heading, .folder-body, .saved-members-empty',
  );
}

export function BookmarkCard({ root, open, bulk, expand }: CardProps) {
  const { folder, source } = root;
  const { id } = folder;
  const folders = [folder];
  const entries = useMemo(() => folderEntries(root.folder), [root]);
  const name = folderName(folder.title);
  const getPath = () => folderPath(source, folders);
  const path = getPath();
  const heading = 'heading-' + id;
  const press = useRef<{ target: EventTarget | null; x: number; y: number } | null>(null);

  function expandFolder(
    { currentTarget, detail }: TargetedMouseEvent<HTMLElement>,
    childId?: string,
  ) {
    const from = childId ? currentTarget : currentTarget.closest('.saved-folder');
    expand({
      path: childId ? [id, childId] : [id],
      openerId: childId ? currentTarget.id : heading,
      origin: detail ? from?.getBoundingClientRect() : undefined,
    });
  }

  return (
    <div
      class="saved-folder"
      role="group"
      data-folder-id={id}
      aria-label={path}
      onPointerDownCapture={(event) => {
        // A click that light-dismisses a popover should only dismiss it.
        press.current =
          event.isPrimary &&
          event.button === 0 &&
          isCardSpace(event) &&
          !document.querySelector(':popover-open')
            ? { target: event.target, x: event.clientX, y: event.clientY }
            : null;
      }}
      onPointerCancel={() => {
        press.current = null;
      }}
      onClick={(event) => {
        const start = press.current;
        press.current = null;
        if (
          !start ||
          start.target !== event.target ||
          event.defaultPrevented ||
          !event.detail ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4
        )
          return;
        expandFolder(event);
      }}
    >
      <div class="saved-row">
        <h3 class="folder-heading">
          <button
            class="category-title"
            id={heading}
            onClick={expandFolder}
            aria-haspopup="dialog"
            aria-label={name}
            aria-describedby={'page-count-' + id + ' heading-tip-' + id}
          >
            <BookmarkIcon name="folder" />
            <span class="category-name">{name}</span>
            <span class="count" id={'page-count-' + id}>
              {messages.value.bookmarks.itemCount(entries.length)}
            </span>
          </button>
        </h3>
        <span class="folder-path" id={'heading-tip-' + id}>
          <span id={'path-' + id}>{path}</span> · {messages.value.bookmarks.expand}
        </span>
        <FolderActions id={id} folders={folders} getPath={getPath} bulk={bulk} />
      </div>
      <BookmarkMembers
        id={id}
        entries={entries}
        open={open}
        enter={(childId, event) => expandFolder(event, childId)}
      />
    </div>
  );
}

export function FolderPlaceholder({ unavailable }: { unavailable: boolean }) {
  return (
    <div class="saved-empty-card">
      <BookmarkIcon name="folder" />
      <p class="saved-empty-title">
        {unavailable ? messages.value.bookmarks.loadError : messages.value.bookmarks.noFolders}
      </p>
      <p class="saved-empty-desc">
        {unavailable
          ? messages.value.bookmarks.checkPermission
          : messages.value.bookmarks.createFolder}
      </p>
    </div>
  );
}
