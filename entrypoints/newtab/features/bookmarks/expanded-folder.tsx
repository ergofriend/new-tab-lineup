import { useSignal, type ReadonlySignal } from '@preact/signals';
import type { RefObject } from 'preact';
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { isFolder, type BookmarkRoot } from '@/shared/browser/bookmarks';
import { matchesQuery, tokenizeQuery } from '@/shared/search';
import type { OpenEntry } from '../../ui/actions';
import { folderName, messages } from '../../ui/language';
import { SearchIcon } from '../../ui/search-icon';
import { isComposing } from '../../ui/shortcuts';
import { BookmarkIcon } from './bookmark-icon';
import { MemberList, openBookmark, type FolderEntry } from './bookmark-members';
import { BulkControls, type BulkOpen } from './bulk-open';
import { FolderActions } from './folder-actions';
import { useFolder } from './use-folder';
import { turnPage, useFolderGrid } from './use-folder-grid';

// Start from the card or row without stretching the text.
function expandFrom({ x, y, width, height }: DOMRectReadOnly) {
  const dx = x + (width - innerWidth) / 2;
  const dy = y + (height - innerHeight) / 2;
  const scale = Math.min(width / innerWidth, height / innerHeight);
  return `translate(${dx}px, ${dy}px) scale(${scale})`;
}

function filterFolder(entries: readonly FolderEntry[], value: string) {
  const tokens = tokenizeQuery(value);
  if (!tokens.length) return entries;
  return entries.filter((node) =>
    matchesQuery(isFolder(node) ? { title: folderName(node.title), url: '' } : node, tokens),
  );
}

function FolderPath({
  folders,
  goToAncestor,
  count,
  page,
  wide,
}: Pick<ReturnType<typeof useFolder>, 'folders' | 'goToAncestor'> & {
  count: number;
  page: ReturnType<typeof useFolderGrid>['page'];
  wide: boolean;
}) {
  const text = messages.value.bookmarks;
  const depth = folders.length - 1;
  const current = folders[depth];
  const name = folderName(current.title);
  const ancestor = (index: number) => {
    const folder = folders[index];
    const label = folderName(folder.title);
    return (
      <li key={folder.id}>
        <button
          id={index === depth - 1 ? 'back-expanded' : undefined}
          title={label}
          onClick={(event) => goToAncestor(index, event)}
        >
          <bdi class="category-name">{label}</bdi>
        </button>
      </li>
    );
  };
  // Always keep the top folder and the immediate parent one click away.
  const middle = folders.slice(1, -2).map((_, index) => ancestor(index + 1));

  return (
    <nav class="folder-path-nav" aria-label={text.path}>
      <BookmarkIcon name="folder" />
      <ol class="folder-trail">
        {depth > 0 && ancestor(0)}
        {middle.length > (wide ? 1 : 0) ? (
          <li class="folder-more">
            <button
              popovertarget="folder-ancestors"
              aria-label={text.showPath}
              title={text.showPath}
            >
              <BookmarkIcon name="more" />
            </button>
            <ol id="folder-ancestors" popover="auto" key={current.id}>
              {middle}
            </ol>
          </li>
        ) : (
          middle
        )}
        {depth > 1 && ancestor(depth - 1)}
        <li class="expanded-title">
          <h1
            id="heading-expanded"
            class="category-name"
            aria-current="page"
            tabIndex={-1}
            title={name}
          >
            {name}
          </h1>
          <span class="count" role="status">
            {text.itemCount(count)}
            {page && (
              <span class="folder-page">
                <span aria-hidden="true">
                  {page.current}
                  {' / '}
                  {page.pages}
                </span>
                <span class="sr-only">{text.page(page.current, page.pages)}</span>
              </span>
            )}
          </span>
        </li>
      </ol>
    </nav>
  );
}

interface Props {
  root: BookmarkRoot;
  path: readonly string[];
  origin?: DOMRectReadOnly;
  input: RefObject<HTMLInputElement | null>;
  showUrls: ReadonlySignal<boolean>;
  snap: boolean;
  open: OpenEntry;
  bulk: BulkOpen;
  close: () => void;
}

export function ExpandedFolder({
  root,
  path,
  origin,
  input,
  showUrls,
  snap,
  open,
  bulk,
  close,
}: Props) {
  const query = useSignal('');
  const { folders, folder, depth, back, goToAncestor, getPath, members } = useFolder(root, {
    path,
    query,
  });
  const { entries, list } = members;
  const overview = useRef<HTMLButtonElement>(null);
  const pressedOutside = useRef(false);
  const text = messages.value;
  const value = query.value;
  const matches = useMemo(() => filterFolder(entries, value), [value, entries, text]);
  const { grid, page } = useFolderGrid(list, folder.id, matches.length, showUrls, snap);

  useLayoutEffect(() => {
    // Moving focus into the view also recovers when sync removes the focused item.
    if (document.activeElement === document.body || document.activeElement?.closest('[inert]'))
      overview.current?.focus({ preventScroll: true });
  }, [entries, grid.columns]);

  return (
    <div
      class="folder-overlay"
      onPointerDown={(event) => {
        pressedOutside.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (pressedOutside.current && event.target === event.currentTarget) close();
      }}
    >
      <section
        id="expanded-folder"
        role="dialog"
        aria-modal="true"
        class={origin && 'from-card'}
        style={{ '--columns': grid.columns, '--from': origin && expandFrom(origin) }}
        aria-labelledby="heading-expanded"
        onKeyDown={(event) => {
          const turn = event.key === 'PageDown' || event.key === 'PageUp';
          if (!turn && event.key !== 'ArrowLeft') return;
          if (event.defaultPrevented || isComposing(event)) return;
          if (event.target === input.current || event.currentTarget.querySelector(':popover-open'))
            return;
          if (
            page &&
            list.current &&
            turn &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey &&
            !event.shiftKey
          ) {
            event.preventDefault();
            list.current.focus({ preventScroll: true });
            turnPage(list.current, event.key === 'PageDown' ? 1 : -1);
          }
          if (depth && event.key === 'ArrowLeft') {
            event.preventDefault();
            back();
          }
        }}
      >
        <header class="expanded-header">
          <FolderPath
            folders={folders}
            goToAncestor={goToAncestor}
            count={matches.length}
            page={page}
            wide={grid.columns === 3}
          />
          <label class="search-box">
            <SearchIcon />
            <input
              id="folder-search"
              type="search"
              ref={input}
              aria-label={text.bookmarks.search}
              placeholder={text.bookmarks.search}
              aria-controls="members-expanded"
              autocomplete="off"
              spellcheck={false}
              value={value}
              onInput={({ currentTarget }) => {
                if (list.current) list.current.scrollTop = 0;
                query.value = currentTarget.value;
              }}
              onKeyDown={(event) => {
                if (event.defaultPrevented || isComposing(event)) return;
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  list.current?.querySelector<HTMLElement>('button, a[href]')?.focus();
                } else if (event.key === 'Enter') {
                  event.preventDefault();
                  // The final input event and Enter can arrive before Preact renders.
                  const current = event.currentTarget.value;
                  if (!current.trim()) return;
                  const [first] = current === value ? matches : filterFolder(entries, current);
                  if (!first) return;
                  if (isFolder(first)) members.enter(first.id);
                  else openBookmark(first, open, event.ctrlKey || event.metaKey);
                }
              }}
            />
          </label>
          <FolderActions
            id={members.id}
            folders={folders}
            getPath={getPath}
            bulk={bulk}
            query={value.trim()}
          />
          <button
            class="expanded-close"
            ref={overview}
            onClick={close}
            title={text.bookmarks.overview + ' (' + text.bookmarks.escape + ')'}
            aria-label={text.bookmarks.overview}
            aria-keyshortcuts="Escape"
          >
            <BookmarkIcon name="close" />
          </button>
          <BulkControls bulk={bulk} />
        </header>
        <MemberList
          key={folder.id}
          {...members}
          grid={grid}
          showUrls={showUrls.value}
          entries={matches}
          empty={value.trim() ? text.results.empty : text.bookmarks.empty}
          open={open}
        />
      </section>
    </div>
  );
}
