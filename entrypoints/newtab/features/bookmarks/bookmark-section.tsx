import { type ReadonlySignal, useSignal } from '@preact/signals';
import { Component, createRef, type RefObject } from 'preact';
import { useRef } from 'preact/hooks';
import type { BookmarkRoot } from '@/shared/browser/bookmarks';
import type { OpenEntry } from '../../ui/actions';
import { PathDialog } from '../../ui/dialogs';
import { isInView, revealFocus } from '../../ui/dom';
import { messages } from '../../ui/language';
import { BookmarkCard, FolderPlaceholder } from './bookmark-card';
import type { Bookmarks } from './bookmark-state';
import { BulkControls } from './bulk-open';
import { LegacyFolders } from './legacy-folders';

interface LibraryProps {
  bookmarks: Bookmarks;
  onOpen: OpenEntry;
  searchInput: RefObject<HTMLInputElement | null>;
}

interface ListProps extends LibraryProps {
  folders?: readonly BookmarkRoot[];
  unavailable: boolean;
  limit: number;
  showPath: (getPath: () => string) => void;
}

interface CardFocus {
  folder: string;
  id: string;
  visible: boolean;
}

// A synced item can keep its ID while moving to a different card.
export function findCardControl(folder: string, id: string) {
  const heading = document.getElementById('heading-' + folder);
  const target = document.getElementById(id);
  return target &&
    !target.matches(':disabled, [hidden], [inert]') &&
    heading?.closest('.saved-folder')?.contains(target)
    ? target
    : heading;
}

// A browser sync can reorder the root cards or remove the one that owned focus.
class FolderList extends Component<ListProps> {
  private readonly list = createRef<HTMLDivElement>();

  override getSnapshotBeforeUpdate(): CardFocus | undefined {
    const active = document.activeElement;
    if (!active || !this.list.current?.contains(active)) return undefined;
    const folder = active.closest<HTMLElement>('.saved-folder')?.dataset.folderId;
    return folder ? { folder, id: active.id, visible: isInView(active, 'any') } : undefined;
  }

  override componentDidUpdate(_prev: ListProps, _state: unknown, focus?: CardFocus) {
    if (!focus) return;
    const restored =
      findCardControl(focus.folder, focus.id) ??
      this.list.current?.querySelector<HTMLElement>('.category-title') ??
      this.props.searchInput.current;
    if (!restored) return;
    // Follow a visible item through a reorder, but respect scrolling away from it.
    if (focus.visible) revealFocus(restored);
    else if (document.activeElement !== restored) restored.focus({ preventScroll: true });
  }

  render({ folders, unavailable, limit, bookmarks, onOpen, showPath }: ListProps) {
    return (
      <div ref={this.list} id="saved-list" style={{ '--visible-rows': String(limit) }}>
        {folders?.map((root) => (
          <BookmarkCard
            key={root.folder.id}
            root={root}
            open={onOpen}
            bulk={bookmarks.bulk}
            unavailable={unavailable}
            showPath={showPath}
            expand={(view) => {
              bookmarks.expanded.value = view;
            }}
          />
        ))}
        {!folders?.length && (folders || unavailable) && (
          <FolderPlaceholder unavailable={unavailable} />
        )}
      </div>
    );
  }
}

function FolderHeader({ bookmarks, onOpen }: Pick<LibraryProps, 'bookmarks' | 'onOpen'>) {
  const folders = bookmarks.folders.value;
  const manager = messages.value.bookmarks.manage;
  return (
    <header class="saved-header">
      <h2 id="saved-heading">
        <span>{messages.value.bookmarks.heading}</span>
      </h2>
      <span id="saved-count" class="count">
        {folders && messages.value.bookmarks.folderCount(folders.length)}
      </span>
      <div class="library-actions" role="group" aria-label={messages.value.bookmarks.actions}>
        <button
          id="manage-bookmarks"
          class="btn-secondary"
          type="button"
          hidden={import.meta.env.FIREFOX}
          onClick={() =>
            onOpen(
              { kind: 'bookmark', title: manager, url: 'chrome://bookmarks/' },
              { openInNewTab: false },
            )
          }
        >
          {manager}
        </button>
        <span id="bookmark-shortcut" hidden={!import.meta.env.FIREFOX}>
          {manager} · {bookmarks.shortcut.value}
        </span>
      </div>
    </header>
  );
}

function BookmarkWarning({
  bookmarks,
  searchInput,
}: Pick<LibraryProps, 'bookmarks' | 'searchInput'>) {
  const retry = useRef<HTMLButtonElement>(null);
  const pending = useSignal(false);
  async function reload() {
    if (pending.peek()) return;
    pending.value = true;
    try {
      await bookmarks.refresh();
    } finally {
      pending.value = false;
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body && document.activeElement !== retry.current)
          return;
        if (bookmarks.unavailable.peek()) retry.current?.focus();
        else
          (
            document.querySelector<HTMLElement>('#saved-list .category-title') ??
            searchInput.current
          )?.focus({ preventScroll: true });
      });
    }
  }
  return (
    <div id="bookmark-warning" class="folder-notice" hidden={!bookmarks.unavailable.value}>
      <span role="alert">{messages.value.bookmarks.refreshError}</span>
      <button
        ref={retry}
        id="retry-bookmarks"
        class="btn-secondary"
        disabled={pending.value}
        onClick={() => void reload()}
      >
        {messages.value.retry}
      </button>
    </div>
  );
}

interface SectionProps extends LibraryProps {
  searching: ReadonlySignal<boolean>;
  limit: ReadonlySignal<number>;
  status: ReadonlySignal<string>;
}

export function BookmarkSection({ searching, limit, status, ...library }: SectionProps) {
  const { bookmarks, onOpen, searchInput } = library;
  const path = useSignal<() => string>();
  return (
    <section id="saved-section" aria-labelledby="saved-heading" hidden={searching}>
      <FolderHeader bookmarks={bookmarks} onOpen={onOpen} />
      <BookmarkWarning bookmarks={bookmarks} searchInput={searchInput} />
      <BulkControls bulk={bookmarks.bulk} />
      <FolderList
        {...library}
        limit={limit.value}
        folders={bookmarks.folders.value}
        unavailable={bookmarks.unavailable.value}
        showPath={(value) => {
          path.value = value;
        }}
      />
      <LegacyFolders legacy={bookmarks.legacy} />
      {path.value !== undefined && (
        <PathDialog
          path={path.value()}
          onClose={() => {
            path.value = undefined;
          }}
        />
      )}
      <p id="saved-status" class="sr-only" role="status" aria-live="polite">
        {status}
      </p>
    </section>
  );
}
