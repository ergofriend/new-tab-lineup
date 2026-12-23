import type { TargetedMouseEvent } from 'preact';
import type { BookmarkRoot } from '@/shared/browser/bookmarks';
import type { OpenEntry } from '../../ui/actions';
import { folderName, messages } from '../../ui/language';
import { isComposing } from '../../ui/shortcuts';
import { BookmarkIcon } from './bookmark-icon';
import { BookmarkMembers } from './bookmark-members';
import type { FolderExpansion } from './bookmark-state';
import type { BulkOpen } from './bulk-open';
import { FolderActions } from './folder-actions';
import { useFolder } from './use-folder';

interface CardProps {
  expand: (view: FolderExpansion) => void;
  root: BookmarkRoot;
  open: OpenEntry;
  bulk: BulkOpen;
}

export function BookmarkCard({ root, open, bulk, expand }: CardProps) {
  const { folders, folder, depth, back, members, getPath } = useFolder(root);
  const { id, entries } = members;
  const name = folderName(folder.title);
  const path = getPath();

  function expandFolder(
    { currentTarget, detail }: TargetedMouseEvent<HTMLButtonElement>,
    childId?: string,
  ) {
    const ids = folders.map((entry) => entry.id);
    if (childId) ids.push(childId);
    // A keyboard activation has no pointer origin and opens immediately.
    const origin = detail
      ? currentTarget.closest('.item-row, .saved-folder')?.getBoundingClientRect()
      : undefined;
    expand({ path: ids, openerId: currentTarget.id, origin });
  }

  return (
    <div
      class="saved-folder"
      role="group"
      data-folder-id={id}
      aria-label={path}
      onKeyDown={(event) => {
        if (!depth || event.defaultPrevented || isComposing(event)) return;
        if (event.key === 'Escape' || event.key === 'ArrowLeft') {
          if (event.currentTarget.querySelector(':popover-open')) return;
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
            aria-label={messages.value.bookmarks.back}
            onClick={back}
          >
            <BookmarkIcon name="back" />
          </button>
        )}
        <h3 class="folder-heading">
          <button
            class="category-title"
            id={'heading-' + id}
            onClick={expandFolder}
            aria-label={name}
            aria-describedby={'page-count-' + id + ' heading-tip-' + id}
          >
            {!depth && <BookmarkIcon name="folder" />}
            <span class="category-name">{name}</span>
            <span class="count" id={'page-count-' + id}>
              {messages.value.bookmarks.itemCount(entries.length)}
            </span>
            <BookmarkIcon name="expand" />
          </button>
        </h3>
        <span class="folder-path" id={'heading-tip-' + id}>
          <span id={'path-' + id}>{path}</span> · {messages.value.bookmarks.expand}
        </span>
        <FolderActions id={id} folders={folders} getPath={getPath} bulk={bulk} />
      </div>
      <BookmarkMembers key={folder.id} {...members} open={open} expand={expandFolder} />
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
