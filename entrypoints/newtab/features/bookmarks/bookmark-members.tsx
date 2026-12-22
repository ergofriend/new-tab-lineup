import { useSignal } from '@preact/signals';
import type { TargetedKeyboardEvent, RefObject } from 'preact';
import { flushSync, memo } from 'preact/compat';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { isFolder, type BookmarkNode, type BookmarkFolder } from '@/shared/browser/bookmarks';
import { formatHost, isNavigableUrl } from '@/shared/urls';
import type { OpenEntry } from '../../ui/actions';
import { Favicon } from '../../ui/favicon';
import { folderName, messages } from '../../ui/language';
import { watchList } from '../../ui/scroll-shadows';
import { isComposing } from '../../ui/shortcuts';
import { BookmarkIcon } from './bookmark-icon';

type LinkNode = BookmarkNode & { url: string };
export type FolderEntry = BookmarkFolder | LinkNode;

interface Actions {
  enter: (childId: string) => void;
  open: OpenEntry;
}

// Browser reads return fresh objects. Pass only the fields that affect each
// row so an unchanged bookmark can keep its rendered title, URL and favicon.
const FolderButton = memo(function FolderButton({
  id,
  title,
  enter,
}: Pick<BookmarkFolder, 'id' | 'title'> & Pick<Actions, 'enter'>) {
  const name = folderName(title);
  const chars = Array.from(name);
  return (
    <button
      class="child-folder"
      id={'child-' + id}
      aria-label={name}
      title={name}
      onClick={() => enter(id)}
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

const BookmarkLink = memo(function BookmarkLink({
  id,
  url,
  title: label,
  open,
}: Pick<LinkNode, 'id' | 'title' | 'url'> & Pick<Actions, 'open'>) {
  const title = label || formatHost(url);
  const entry = { kind: 'bookmark', title, url } as const;
  const enabled = isNavigableUrl(url);
  return (
    <a
      class="saved-page-link"
      id={'link-page-' + id}
      href={enabled ? url : undefined}
      aria-disabled={enabled ? undefined : true}
      aria-description={url}
      onClick={(event) => {
        event.preventDefault();
        if (enabled) open(entry, { openInNewTab: event.ctrlKey || event.metaKey });
      }}
      onAuxClick={(event) => {
        if (event.button !== 1) return;
        event.preventDefault();
        if (enabled) open(entry, { openInNewTab: true });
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

const batchSize = 48;
interface RowsProps extends Actions {
  entries: readonly FolderEntry[];
  start: number;
}
function Rows({ entries, start, open, enter }: RowsProps) {
  return (
    <>
      {entries.slice(start, start + batchSize).map((node) => (
        <li key={node.id} class="item-row">
          {isFolder(node) ? (
            <FolderButton id={node.id} title={node.title} enter={enter} />
          ) : (
            <BookmarkLink id={node.id} title={node.title} url={node.url} open={open} />
          )}
        </li>
      ))}
    </>
  );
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
  if (event.key !== 'Home' && event.key !== 'End') return;
  event.preventDefault();
  const list = event.currentTarget;
  list.scrollTo({ top: event.key === 'Home' ? 0 : list.scrollHeight, behavior: 'instant' });
}

interface MembersProps extends Actions {
  id: string;
  list: RefObject<HTMLUListElement | null>;
  entries: readonly FolderEntry[];
  onRowsReady: () => void;
}

export function BookmarkMembers({ id, list, entries, open, enter, onRowsReady }: MembersProps) {
  const top = useRef<HTMLButtonElement>(null);
  const showTop = useSignal(false);
  const scrolling = useSignal(false);
  const timer = useRef<number>(0);
  // Reuse previous batches so that appending rows leaves their DOM and favicons alone.
  const batches = useMemo(
    () =>
      Array.from({ length: Math.ceil(entries.length / batchSize) }, (_, index) => (
        <Rows key={index} start={index * batchSize} entries={entries} open={open} enter={enter} />
      )),
    [entries, open, enter],
  );
  const [visible, setVisible] = useState(1);
  const busy = visible < batches.length;
  useLayoutEffect(() => {
    const members = list.current;
    if (!members) return undefined;
    const stopWatching = watchList(members);
    return () => {
      stopWatching();
      window.clearTimeout(timer.current);
    };
  }, [list]);
  useLayoutEffect(() => {
    if (!busy) {
      if (batches.length > 1) onRowsReady();
      return undefined;
    }
    const frame = requestAnimationFrame(() => setVisible(visible + 1));
    return () => cancelAnimationFrame(frame);
  }, [busy, visible, batches.length, onRowsReady]);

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
      <ul
        id={'members-' + id}
        class={scrolling.value ? 'item-list saved-members scrolling' : 'item-list saved-members'}
        tabIndex={0}
        ref={list}
        aria-labelledby={'heading-' + id}
        aria-busy={busy || undefined}
        style={{ '--item-count': String(entries.length) }}
        onKeyDown={jump}
        onScroll={(event) => {
          const members = event.currentTarget;
          // A queued scroll may arrive after the user entered another folder.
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
      >
        {entries.length ? (
          batches.slice(0, visible)
        ) : (
          <li class="saved-members-empty">{messages.value.bookmarks.empty}</li>
        )}
      </ul>
    </div>
  );
}
