import { signal, useSignal } from '@preact/signals';
import type { TargetedKeyboardEvent, TargetedMouseEvent, TargetedEvent, RefObject } from 'preact';
import { flushSync, memo } from 'preact/compat';
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { isFolder, type BookmarkNode, type BookmarkFolder } from '@/shared/browser/bookmarks';
import { lazy } from '@/shared/scheduling';
import { formatHost, isNavigableUrl } from '@/shared/urls';
import type { OpenEntry } from '../../ui/actions';
import { Favicon } from '../../ui/favicon';
import { folderName, messages } from '../../ui/language';
import { watchList } from '../../ui/scroll-shadows';
import { isComposing } from '../../ui/shortcuts';
import { BookmarkIcon } from './bookmark-icon';
import { gridCell, gridRows, visibleEntries, type FolderGrid } from './folder-grid';
import type { watchRows } from './virtual-rows';

type LinkNode = BookmarkNode & { url: string };
export type FolderEntry = BookmarkFolder | LinkNode;

interface Actions {
  enter: (childId: string, event: TargetedMouseEvent<HTMLButtonElement>) => void;
  open: OpenEntry;
}

// Browser reads return fresh objects. Pass only the fields that affect each
// row so an unchanged bookmark can keep its rendered title, URL and favicon.
const FolderButton = memo(function FolderButton({
  id,
  prefix,
  title,
  enter,
}: Pick<BookmarkFolder, 'id' | 'title'> & { prefix: string } & Pick<Actions, 'enter'>) {
  const name = folderName(title);
  const chars = Array.from(name);
  return (
    <button
      class="child-folder"
      id={prefix + 'child-' + id}
      aria-label={name}
      title={name}
      aria-haspopup={prefix ? undefined : 'dialog'}
      onClick={(event) => enter(id, event)}
    >
      <BookmarkIcon name="folder" />
      <span class="folder-label">
        <span class="category-name">{chars.length > 14 ? chars.slice(0, -5).join('') : name}</span>
        <span class="folder-suffix">{chars.length > 14 ? chars.slice(-5).join('') : ''}</span>
      </span>
      <BookmarkIcon name="enter" />
    </button>
  );
});

export function openBookmark(
  { title, url }: Pick<LinkNode, 'title' | 'url'>,
  open: OpenEntry,
  openInNewTab: boolean,
) {
  if (isNavigableUrl(url))
    open({ kind: 'bookmark', title: title || formatHost(url), url }, { openInNewTab });
}

const BookmarkLink = memo(function BookmarkLink({
  id,
  prefix,
  url,
  title: label,
  open,
}: Pick<LinkNode, 'id' | 'title' | 'url'> & { prefix: string } & Pick<Actions, 'open'>) {
  const title = label || formatHost(url);
  const entry = { title, url };
  const enabled = isNavigableUrl(url);
  return (
    <a
      class="saved-page-link"
      id={prefix + 'link-page-' + id}
      href={enabled ? url : undefined}
      aria-disabled={enabled ? undefined : true}
      aria-description={url}
      onClick={(event) => {
        event.preventDefault();
        openBookmark(entry, open, event.ctrlKey || event.metaKey);
      }}
      onAuxClick={(event) => {
        if (event.button !== 1) return;
        event.preventDefault();
        openBookmark(entry, open, true);
      }}
    >
      <Favicon url={url} />
      <span class="item-main">
        <span class="item-title">{title}</span>
        <span class="item-url">{formatHost(url, { decodePath: true })}</span>
      </span>
    </a>
  );
});

// Render short folders directly. While the chunk loads, fill the largest card (10 rows).
const inlineLimit = 48;
const initialRows = Array.from({ length: 10 }, (_, index) => index);
const virtualRows = signal<typeof watchRows | null>();
const loadRows = lazy(async () => {
  virtualRows.value = await import('./virtual-rows').then(
    (module) => module.watchRows,
    () => null,
  );
});

function useRows(
  list: RefObject<HTMLUListElement | null>,
  length: number,
  count: number,
  showUrls?: boolean,
) {
  const adapter = length > inlineLimit ? virtualRows.value : null;
  const visible = useSignal<readonly number[]>();
  // A URL setting change can alter the row count without resizing the dialog.
  useLayoutEffect(() => {
    if (adapter === undefined) void loadRows();
    if (!adapter || !list.current) return undefined;
    return adapter(list.current, count, (indexes) => {
      visible.value = indexes;
    });
  }, [adapter, list, count, showUrls]);
  // An extension update can invalidate a chunk. Keep every link reachable.
  if (adapter === null) return { visible: null, busy: false };
  const indexes = visible.value?.filter((index) => index < count);
  return { visible: indexes?.length ? indexes : initialRows, busy: adapter === undefined };
}

// Native Tab navigation needs the next focusable row in either direction.
// With focus outside the rows, Tab enters at the start and Shift+Tab at the end.
function keyboardRows(entries: readonly FolderEntry[], active?: string) {
  const last = entries.length - 1;
  const index = active ? entries.findIndex((entry) => entry.id === active) : -1;
  const pinned = [0, last];
  if (index >= 0) pinned.push(index);
  function pin(start: number, step: 1 | -1) {
    for (let i = start; i >= 0 && i <= last; i += step) {
      const entry = entries[i];
      if (isFolder(entry) || isNavigableUrl(entry.url)) {
        pinned.push(i);
        return;
      }
    }
  }
  pin(index < 0 ? 0 : index + 1, 1);
  pin(index < 0 ? last : index - 1, -1);
  return pinned;
}

function jump(event: TargetedKeyboardEvent<HTMLUListElement>) {
  if (
    event.target !== event.currentTarget ||
    isComposing(event) ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey
  )
    return;
  const list = event.currentTarget;
  if (event.key === 'Tab' && list.hasAttribute('data-snap') && list.scrollTop > 0) {
    // The first mounted item can be many pages above the page we just chose.
    const page = Math.round(list.scrollTop / list.clientHeight);
    const first = list.querySelector<HTMLElement>(`[data-page="${page}"] :is(button, a[href])`);
    if (first) {
      event.preventDefault();
      first.focus({ preventScroll: true });
    }
    return;
  }
  if (event.key !== 'Home' && event.key !== 'End') return;
  event.preventDefault();
  // Chromium can apply the last scrollbar drag after keydown, before the next frame.
  const toStart = event.key === 'Home';
  requestAnimationFrame(() => {
    if (document.activeElement === list)
      list.scrollTo({ top: toStart ? 0 : list.scrollHeight, behavior: 'instant' });
  });
}

interface MembersProps extends Actions {
  id: string;
  list: RefObject<HTMLUListElement | null>;
  entries: readonly FolderEntry[];
  returnTo?: string;
}

interface ListProps extends MembersProps {
  grid?: FolderGrid;
  showUrls?: boolean;
  empty?: string;
  scrolling?: boolean;
  onScroll?: (event: TargetedEvent<HTMLUListElement>) => void;
}

export function MemberList({
  id,
  list,
  entries,
  open,
  enter,
  returnTo,
  grid,
  showUrls,
  empty,
  scrolling,
  onScroll,
}: ListProps) {
  const count = grid ? gridRows(entries.length, grid) : entries.length;
  const prefix = grid ? 'expanded-' : '';
  const { visible, busy } = useRows(list, entries.length, count, showUrls);
  const focused = useSignal(returnTo);
  const virtual = visible !== null;
  const active = virtual ? focused.value : undefined;
  const pinned = useMemo(
    () => (virtual ? keyboardRows(entries, active) : []),
    [virtual, active, entries],
  );
  const indexes = visible ? visibleEntries(visible, pinned, entries.length, grid) : null;

  function row(index: number, position: number) {
    const node = entries[index];
    const cell = grid && gridCell(index, grid);
    const page = cell && grid?.snap ? Math.floor(cell.row / grid.rows) : undefined;
    const skipped = indexes && position ? index - indexes[position - 1] - 1 : 0;
    const spacer = skipped ? { '--skipped': skipped } : undefined;
    return (
      <li
        key={node.id}
        class="item-row"
        aria-posinset={grid || indexes ? index + 1 : undefined}
        aria-setsize={grid || indexes ? entries.length : undefined}
        data-page={page}
        data-page-start={cell?.pageStart ? '' : undefined}
        data-column={cell && cell.column + 1}
        style={cell ? { gridColumn: cell.column + 1 + ' / span 1', '--row': cell.row } : spacer}
        onFocusIn={() => {
          focused.value = node.id;
          if (page !== undefined && list.current) {
            // Tab can otherwise center an item between two pages.
            list.current.scrollTop = page * list.current.clientHeight;
          }
        }}
      >
        {isFolder(node) ? (
          <FolderButton id={node.id} prefix={prefix} title={node.title} enter={enter} />
        ) : (
          <BookmarkLink
            id={node.id}
            prefix={prefix}
            title={node.title}
            url={node.url}
            open={open}
          />
        )}
      </li>
    );
  }

  const listClass = grid ? 'expanded-members' : 'saved-members';
  return (
    <ul
      id={'members-' + id}
      class={'item-list ' + listClass + (scrolling ? ' scrolling' : '')}
      data-columns={grid?.columns}
      data-snap={grid?.snap ? '' : undefined}
      tabIndex={0}
      ref={list}
      aria-labelledby={'heading-' + id}
      aria-busy={busy || undefined}
      style={grid ? { '--grid-rows': count } : { '--item-count': String(entries.length) }}
      onKeyDown={jump}
      onFocusOut={({ currentTarget, relatedTarget }) => {
        // Tab needs the next row to survive the blur of its neighbour.
        if (
          relatedTarget instanceof Node &&
          relatedTarget !== currentTarget &&
          currentTarget.contains(relatedTarget)
        )
          return;
        focused.value = undefined;
      }}
      onScroll={onScroll}
    >
      {entries.length ? (
        Array.from(indexes ?? entries.keys(), row)
      ) : (
        <li class="saved-members-empty">{empty ?? messages.value.bookmarks.empty}</li>
      )}
    </ul>
  );
}

export function BookmarkMembers(props: Omit<MembersProps, 'list' | 'returnTo'>) {
  const { id } = props;
  const list = useRef<HTMLUListElement>(null);
  const top = useRef<HTMLButtonElement>(null);
  const showTop = useSignal(false);
  const scrolling = useSignal(false);
  const timer = useRef<number>(0);
  useLayoutEffect(() => {
    const members = list.current;
    if (!members) return undefined;
    const stopWatching = watchList(members);
    return () => {
      stopWatching();
      window.clearTimeout(timer.current);
    };
  }, [list]);

  const label = messages.value.bookmarks.top;
  return (
    <div class="folder-body">
      <button
        id={'top-' + id}
        ref={top}
        class="folder-top"
        title={label}
        aria-label={label}
        aria-controls={'members-' + id}
        hidden={!showTop.value}
        inert={!showTop.value}
        onClick={() => {
          const members = list.current;
          if (!members) return;
          members.scrollTo({ top: 0, behavior: 'instant' });
          members.focus({ preventScroll: true });
          // Release the overlay's hit area before the click handler returns.
          flushSync(() => {
            showTop.value = false;
          });
        }}
      >
        <BookmarkIcon name="top" />
      </button>
      <MemberList
        {...props}
        list={list}
        scrolling={scrolling.value}
        onScroll={(event) => {
          const members = event.currentTarget;
          // A queued scroll can arrive after a sync removes the card.
          if (!top.current || members !== list.current) return;
          // Show after the first row leaves view, then keep it until the top.
          showTop.value = showTop.peek()
            ? members.scrollTop > 0
            : members.scrollTop >= (members.firstElementChild?.clientHeight || 1);
          if (!showTop.peek() && document.activeElement === top.current)
            members.focus({ preventScroll: true });
          scrolling.value = true;
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => {
            scrolling.value = false;
          }, 800);
        }}
      />
    </div>
  );
}
