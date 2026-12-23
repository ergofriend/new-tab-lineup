import { useSignal } from '@preact/signals';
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
import { useFolder } from './use-folder';

function columnCount() {
  if (window.innerWidth >= 1040) return 3;
  if (window.innerWidth > 700) return 2;
  return 1;
}

// Fit the tab inside the source bounds without stretching text in a short row.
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

interface Props {
  root: BookmarkRoot;
  path: readonly string[];
  origin?: DOMRectReadOnly;
  input: RefObject<HTMLInputElement | null>;
  open: OpenEntry;
  close: () => void;
}

export function ExpandedFolder({ root, path, origin, input, open, close }: Props) {
  const columns = useSignal(columnCount());
  const query = useSignal('');
  const { folder, depth, back, members } = useFolder(root, { path, query });
  const { entries, list } = members;
  const overview = useRef<HTMLButtonElement>(null);
  const text = messages.value;
  const name = folderName(folder.title);
  const value = query.value;
  const matches = useMemo(() => filterFolder(entries, value), [value, entries, text]);

  useLayoutEffect(() => {
    // Moving focus into the view also recovers when sync removes the focused item.
    if (document.activeElement === document.body || document.activeElement?.closest('[inert]'))
      overview.current?.focus({ preventScroll: true });
  }, [entries]);

  useLayoutEffect(() => {
    const grid = list.current;
    if (!grid) return undefined;
    const rowHeight = () => grid.firstElementChild?.clientHeight || 1;
    const maxScroll = () => grid.scrollHeight - grid.clientHeight;
    // Media queries can change the viewport before the resize event fires.
    const previous = { row: rowHeight(), max: maxScroll(), top: grid.scrollTop };
    const rememberScroll = () => {
      previous.top = grid.scrollTop;
    };
    const resize = () => {
      const next = columnCount();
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
    return () => {
      grid.removeEventListener('scroll', rememberScroll);
      window.removeEventListener('resize', resize);
    };
  }, [columns, list, folder.id, matches.length]);

  return (
    <section
      id="expanded-folder"
      class={origin && 'from-card'}
      style={origin && { '--from': expandFrom(origin) }}
      aria-labelledby="heading-expanded"
      onKeyDown={(event) => {
        if (event.defaultPrevented || isComposing(event)) return;
        if (depth && event.key === 'ArrowLeft' && event.target !== input.current) {
          event.preventDefault();
          back();
        }
      }}
    >
      <header class="expanded-header">
        <div class="expanded-navigation">
          <button ref={overview} onClick={close} aria-keyshortcuts="Escape">
            <BookmarkIcon name="back" />
            {text.bookmarks.overview}
          </button>
          <kbd aria-hidden="true">{text.bookmarks.escape}</kbd>
        </div>
        <div class="expanded-toolbar">
          <div class="expanded-title">
            {depth > 0 ? (
              <button
                id="back-expanded"
                onClick={back}
                aria-label={text.bookmarks.back}
                title={text.bookmarks.back}
              >
                <BookmarkIcon name="back" />
              </button>
            ) : (
              <BookmarkIcon name="folder" />
            )}
            <h1 id="heading-expanded" class="category-name" tabIndex={-1} title={name}>
              {name}
            </h1>
            <span class="count" role="status">
              {text.bookmarks.itemCount(matches.length)}
            </span>
          </div>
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
        </div>
      </header>
      <MemberList
        key={folder.id}
        {...members}
        columns={columns.value}
        entries={matches}
        empty={value.trim() ? text.results.empty : text.bookmarks.empty}
        open={open}
      />
    </section>
  );
}
