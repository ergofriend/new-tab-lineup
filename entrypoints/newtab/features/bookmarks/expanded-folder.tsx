import { signal, useSignal, type ReadonlySignal } from '@preact/signals';
import type { RefObject } from 'preact';
import { flushSync } from 'preact/compat';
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

function columnCount(items: number) {
  if (items > 20 && window.innerWidth >= 1040) return 3;
  if (items > 6 && window.innerWidth > 700) return 2;
  return 1;
}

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
  wide,
}: Pick<ReturnType<typeof useFolder>, 'folders' | 'goToAncestor'> & {
  count: number;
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
          onClick={() => goToAncestor(index)}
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
  open: OpenEntry;
  bulk: BulkOpen;
  close: () => void;
}

export function ExpandedFolder({ root, path, origin, input, showUrls, open, bulk, close }: Props) {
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
  // Size the columns for the folder so filtering only moves the bottom edge.
  const columns = useMemo(() => signal(columnCount(entries.length)), [entries.length]);
  const rows = (count: number) => Math.max(1, Math.ceil(count / columns.value));
  const visibleRows = rows(matches.length);

  useLayoutEffect(() => {
    // Moving focus into the view also recovers when sync removes the focused item.
    if (document.activeElement === document.body || document.activeElement?.closest('[inert]'))
      overview.current?.focus({ preventScroll: true });
  }, [entries, columns.value]);

  useLayoutEffect(() => {
    const grid = list.current;
    if (!grid) return undefined;
    const style = getComputedStyle(grid);
    const rowHeight = () =>
      parseFloat(style.getPropertyValue('--row-height')) + parseFloat(style.rowGap);
    const maxScroll = () => grid.scrollHeight - grid.clientHeight;
    // Media queries can change the viewport before the resize event fires.
    const previous = { row: rowHeight(), max: maxScroll(), top: grid.scrollTop };
    const rememberScroll = () => {
      previous.top = grid.scrollTop;
    };
    const resize = () => {
      const next = columnCount(entries.length);
      const reflow = next !== columns.peek();
      const max = maxScroll();
      if (rowHeight() === previous.row && max === previous.max) rememberScroll();
      const first = Math.ceil(previous.top / previous.row) * columns.peek();
      // Resize can precede the scroll event from End. A taller viewport may
      // already have clamped that jump to the new, shorter scroll range.
      const top = grid.scrollTop;
      const atEnd =
        (previous.top > 0 && previous.top >= previous.max - 1) ||
        (top > previous.top && top >= Math.min(previous.max, max) - 1);
      if (reflow) {
        flushSync(() => {
          columns.value = next;
        });
      }
      const row = rowHeight();
      previous.max = maxScroll();
      // Keep the last item in view at the end, otherwise anchor the first full row.
      if (atEnd) grid.scrollTop = previous.max;
      else if (reflow || row !== previous.row) grid.scrollTop = Math.floor(first / next) * row;
      previous.row = row;
      rememberScroll();
    };
    grid.addEventListener('scroll', rememberScroll);
    window.addEventListener('resize', resize);
    const unsubscribe = showUrls.subscribe(resize);
    return () => {
      unsubscribe();
      grid.removeEventListener('scroll', rememberScroll);
      window.removeEventListener('resize', resize);
    };
  }, [columns, list, folder.id, entries.length, matches.length, showUrls]);

  return (
    <div
      class="folder-overlay"
      style={{
        '--columns': columns.value,
        '--rows': visibleRows,
        '--hidden-rows': rows(entries.length) - visibleRows,
      }}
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
        style={origin && { '--from': expandFrom(origin) }}
        aria-labelledby="heading-expanded"
        onKeyDown={(event) => {
          if (event.defaultPrevented || isComposing(event)) return;
          if (depth && event.key === 'ArrowLeft' && event.target !== input.current) {
            if (event.currentTarget.querySelector(':popover-open')) return;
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
            wide={columns.value === 3}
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
          columns={columns.value}
          showUrls={showUrls.value}
          entries={matches}
          empty={value.trim() ? text.results.empty : text.bookmarks.empty}
          open={open}
        />
      </section>
    </div>
  );
}
