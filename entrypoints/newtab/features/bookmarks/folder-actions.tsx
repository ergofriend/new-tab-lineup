import { useSignal } from '@preact/signals';
import { useRef } from 'preact/hooks';
import type { BookmarkFolder } from '@/shared/browser/bookmarks';
import { folderName, messages } from '../../ui/language';
import { BookmarkIcon } from './bookmark-icon';
import { CONFIRM_BULK_LINKS, MAX_BULK_LINKS, directLinks, type BulkOpen } from './bulk-open';

interface Props {
  id: string;
  folders: readonly BookmarkFolder[];
  getPath: () => string;
  bulk: BulkOpen;
  query?: string;
}

export function FolderActions({ id, folders, getPath, bulk, query = '' }: Props) {
  const visible = useSignal(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const folder = folders[folders.length - 1];
  const text = messages.value;
  const menu = 'folder-options-' + id;
  // Avoid scanning every bookmark on startup and on each search keystroke.
  const links = visible.value ? directLinks(folder, query) : undefined;
  return (
    <>
      <button
        ref={trigger}
        id={'actions-' + id}
        class="btn-ghost folder-options-trigger"
        title={text.bookmarks.options}
        aria-label={folderName(folder.title) + ' · ' + text.bookmarks.options}
        popovertarget={menu}
      >
        <BookmarkIcon name="more" />
      </button>
      <div
        ref={popup}
        id={menu}
        key={folder.id}
        class="folder-options"
        popover="auto"
        onBeforeToggle={(event) => {
          if (event.newState === 'open') visible.value = true;
        }}
        onToggle={(event) => {
          // Keep the action mounted until the browser returns focus to the trigger.
          if (event.newState === 'closed') visible.value = false;
        }}
      >
        {links && (
          <>
            <p dir="auto">{getPath()}</p>
            <button
              id={'open-all-' + id}
              disabled={!links.length}
              aria-disabled={!links.length || !bulk.ready.value || bulk.busy.value}
              aria-haspopup={links.length >= CONFIRM_BULK_LINKS ? 'dialog' : undefined}
              onClick={() => {
                if (!bulk.ready.peek() || bulk.busy.peek()) return;
                // Give the confirmation dialog a stable place to return focus.
                popup.current?.hidePopover();
                trigger.current?.focus({ preventScroll: true });
                void bulk.open(folders, getPath, links, query);
              }}
            >
              {links.length > MAX_BULK_LINKS
                ? text.bulk.openFirst(MAX_BULK_LINKS, links.length, !!query)
                : text.bulk.open(links.length, !!query)}
            </button>
          </>
        )}
      </div>
    </>
  );
}
