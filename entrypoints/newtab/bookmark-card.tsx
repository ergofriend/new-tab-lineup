import { createRef, render, type TargetedKeyboardEvent, type RefObject } from 'preact';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { CONFIRM_BULK_LINKS, MAX_BULK_LINKS } from './bulk-open';
import { quantity, t } from './language';
import { initFavicon, type RowRenderOptions } from './render';
import { watchList } from './scroll-shadows';
import { isComposing } from './shortcuts';
import {
  formatHost,
  isFolder,
  isNavigableUrl,
  type BookmarkNode,
  type BookmarkFolder,
} from './services/browser-data';
import type { BookmarkBarItem } from './types';

type LinkNode = BookmarkNode & { url: string };
type FolderEntry = BookmarkFolder | LinkNode;

interface Actions {
  enter: (child: BookmarkFolder) => void;
  open: RowRenderOptions['onOpen'];
}

interface CardProps extends Actions {
  rootId: string;
  path: string;
  nested: boolean;
  back: () => void;
  busy: boolean;
  unavailable: boolean;
  showPath: (path: string) => void;
  openAll: (links: readonly BookmarkBarItem[], path: string) => void;
  onRowsReady: () => void;
}

function Icon({
  d,
  className,
  size = 18,
}: {
  d: string | string[];
  className?: string;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width={size === 14 ? '1.8' : '1.7'}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      class={className}
    >
      {(typeof d === 'string' ? [d] : d).map((path) => (
        <path key={path} d={path} />
      ))}
    </svg>
  );
}

function FolderIcon() {
  return (
    <Icon
      className="folder-icon"
      d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"
    />
  );
}

export function folderName(folder: BookmarkFolder) {
  return folder.title.trim() ? folder.title : t('名前のないフォルダー', 'Unnamed folder');
}

function FolderButton({ folder, enter }: { folder: BookmarkFolder; enter: Actions['enter'] }) {
  const name = folderName(folder);
  const chars = Array.from(name);
  return (
    <button
      class="child-folder"
      id={'child-' + folder.id}
      aria-label={name}
      title={name}
      onClick={() => enter(folder)}
    >
      <FolderIcon />
      <span class="folder-label">
        <span class="category-name">{chars.length > 14 ? chars.slice(0, -5).join('') : name}</span>
        <span class="folder-suffix">{chars.length > 14 ? chars.slice(-5).join('') : ''}</span>
      </span>
      <Icon size={14} d="M9 6l6 6-6 6" className="folder-chevron" />
    </button>
  );
}

function BookmarkLink({ node, open }: { node: LinkNode; open: Actions['open'] }) {
  const { url } = node;
  const title = node.title || formatHost(url);
  const entry = { kind: 'bookmark', title, url } as const;
  const enabled = isNavigableUrl(url);
  return (
    <a
      class="saved-page-link"
      id={'link-page-' + node.id}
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
      <img
        ref={(img) => {
          if (img) initFavicon(img, url);
        }}
        alt=""
      />
      <span class="item-main">
        <span class="item-title">{title}</span>
        <span class="item-url">{formatHost(url, { decodePath: true })}</span>
      </span>
    </a>
  );
}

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
            <FolderButton folder={node} enter={enter} />
          ) : (
            <BookmarkLink node={node} open={open} />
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

function updateTop(members: HTMLUListElement, button: HTMLButtonElement) {
  const hide = button.hidden
    ? members.scrollTop < (members.firstElementChild?.clientHeight || 1)
    : members.scrollTop <= 0;
  if (hide === button.hidden) return;
  if (hide && document.activeElement === button) members.focus({ preventScroll: true });
  button.inert = hide;
  button.hidden = hide;
}

function Members({ id, list, entries, open, enter, onRowsReady }: MembersProps) {
  const top = useRef<HTMLButtonElement>(null);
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

  const label = t('先頭に戻る', 'Back to top');
  return (
    <div class="folder-body">
      <button
        id={'top-' + id}
        ref={top}
        class="folder-top"
        title={label}
        aria-label={label}
        aria-controls={'members-' + id}
        hidden
        inert
        onClick={(event) => {
          const members = list.current;
          if (!members) return;
          members.scrollTo({ top: 0, behavior: 'instant' });
          members.focus({ preventScroll: true });
          updateTop(members, event.currentTarget);
        }}
      >
        <Icon d="M12 20V4m-7 7 7-7 7 7" />
      </button>
      <ul
        id={'members-' + id}
        class="item-list saved-members"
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
          updateTop(members, top.current);
          members.classList.add('scrolling');
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => members.classList.remove('scrolling'), 800);
        }}
      >
        {entries.length ? (
          batches.slice(0, visible)
        ) : (
          <li class="saved-members-empty">{t('このフォルダーは空です', 'This folder is empty')}</li>
        )}
      </ul>
    </div>
  );
}

function bulkLabel(count: number) {
  return count > MAX_BULK_LINKS
    ? t(
        '直下の先頭' + MAX_BULK_LINKS + '件を開く（全' + count + '件）',
        'Open first ' + MAX_BULK_LINKS + ' of ' + count + ' direct links',
      )
    : t('直下のリンクを開く（' + count + '件）', 'Open direct links (' + count + ')');
}

export function renderFolder(
  card: HTMLElement,
  signature: string,
  folder: BookmarkFolder,
  options: CardProps,
) {
  const { rootId: id } = options;
  const name = folderName(folder);
  const entries = folder.children.filter(
    (node): node is FolderEntry => !!node.url || isFolder(node),
  );
  const links = entries.flatMap(({ title, url }) =>
    url && isNavigableUrl(url) ? [{ title, url }] : [],
  );
  const action = bulkLabel(links.length);
  const list = createRef<HTMLUListElement>();
  card.setAttribute('aria-label', options.path);
  render(
    <>
      <div class="saved-row">
        {options.nested && (
          <button
            id={'back-' + id}
            class="btn-ghost folder-back"
            aria-label={t('親フォルダーに戻る', 'Back to parent folder')}
            onClick={options.back}
          >
            <Icon d="M20 12H4m7-7-7 7 7 7" />
          </button>
        )}
        <h3
          class="category-title"
          id={'heading-' + id}
          tabIndex={0}
          aria-label={name}
          aria-describedby={'page-count-' + id + ' path-' + id}
        >
          {!options.nested && <FolderIcon />}
          <span class="category-name">{name}</span>
          <span class="count" id={'page-count-' + id}>
            {quantity(entries.length, '件', 'item')}
          </span>
        </h3>
        <span class="folder-path" id={'path-' + id}>
          {options.path}
        </span>
        <button
          id={'info-' + id}
          class="btn-ghost folder-info"
          aria-label={t('フォルダーの場所を表示', 'Show folder path')}
          aria-haspopup="dialog"
          onClick={() => options.showPath(options.path)}
        >
          <Icon d={['M12 11v5m0-9v.2', 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0']} />
        </button>
        <button
          id={'open-all-' + id}
          class="btn-ghost open-all-btn"
          data-empty={!links.length}
          disabled={options.unavailable || !links.length}
          aria-disabled={options.unavailable || !links.length || options.busy}
          aria-label={name + ' · ' + action}
          aria-haspopup={links.length >= CONFIRM_BULK_LINKS ? 'dialog' : undefined}
          onClick={() => options.openAll(links, options.path)}
        >
          <Icon
            d={[
              'M15 3h6v6m0-6-8 8',
              'M11 4H9a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-2',
              'M3 9v10a2 2 0 0 0 2 2h10',
            ]}
          />
          <span>{action}</span>
        </button>
      </div>
      <Members
        key={signature}
        id={id}
        list={list}
        entries={entries}
        open={options.open}
        enter={options.enter}
        onRowsReady={options.onRowsReady}
      />
    </>,
    card,
  );
  if (!list.current) throw new Error('Bookmark list did not mount');
  return list.current;
}

export function renderFolderPlaceholder(unavailable: boolean) {
  const empty = document.createElement('div');
  empty.className = 'saved-empty-card';
  render(
    <>
      <FolderIcon />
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
    </>,
    empty,
  );
  return empty;
}
