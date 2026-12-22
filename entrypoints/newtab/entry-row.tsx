import type { ReadonlySignal } from '@preact/signals';
import { useMemo, useState } from 'preact/hooks';
import { faviconTone, type FaviconTone } from './favicon-contrast';
import { t } from './language';
import { getEntryIdentity } from './search';
import { isComposing } from './shortcuts';
import {
  formatHost,
  getFaviconUrl,
  isFileUrl,
  isHttpUrl,
  isNavigableUrl,
} from './services/browser-data';
import type { BookmarkBarItem, EntryKind, UnifiedEntry } from './types';

const BADGE_META: Record<EntryKind, { cls: string; label: string; ja: string }> = {
  tab: { cls: 'badge-tab', label: 'Tab', ja: 'タブ' },
  closed: { cls: 'badge-closed', label: 'Closed', ja: '最近閉じたタブ' },
  bookmark: { cls: 'badge-bm', label: 'Bookmark', ja: 'ブックマーク' },
  history: { cls: 'badge-hist', label: 'History', ja: '履歴' },
  top: { cls: 'badge-hist', label: 'Top', ja: 'よく見るサイト' },
};

export type OpenEntry = (entry: UnifiedEntry, options: { openInNewTab: boolean }) => void;

export function getSearchOptionId(index: number): string {
  return `search-option-${index}`;
}

const globe =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='%23888892' stroke-width='1.5'%3E%3Ccircle cx='10' cy='10' r='7.3'/%3E%3Cellipse cx='10' cy='10' rx='3' ry='7.3'/%3E%3Cpath d='M3 10h14'/%3E%3C/svg%3E";

export function Favicon({ url, fallback }: { url: string; fallback?: string }) {
  const src = useMemo(() => getFaviconUrl(url, fallback), [url, fallback]);
  const [loaded, setLoaded] = useState<{ src: string; tone: FaviconTone | 'failed' }>();
  const tone = loaded?.src === src ? loaded.tone : undefined;
  const missing = !src || tone === 'failed';
  return (
    <img
      key={src}
      class="favicon"
      alt=""
      loading="lazy"
      src={missing ? globe : src}
      data-favicon-tone={missing ? 'normal' : tone}
      onLoad={({ currentTarget }) => {
        if (!missing) setLoaded({ src, tone: faviconTone(currentTarget) });
      }}
      onError={() => {
        if (!missing) setLoaded({ src, tone: 'failed' });
      }}
    />
  );
}

interface RowProps {
  entry: UnifiedEntry;
  onOpen: OpenEntry;
  onClose?: (tabId: number) => void;
  optionId?: string;
  active?: boolean;
}

function stopPropagation(event: Event) {
  event.stopPropagation();
}

export function EntryRow({ entry, onOpen, onClose, optionId, active }: RowProps) {
  const badge = BADGE_META[entry.kind];
  const tabId = entry.kind === 'tab' && onClose ? entry.tabId : undefined;
  const fallback = entry.kind === 'tab' || entry.kind === 'closed' ? entry.favIconUrl : undefined;
  const open = (event: MouseEvent | KeyboardEvent) =>
    onOpen(entry, { openInNewTab: event.ctrlKey || event.metaKey });
  return (
    <li
      class={active ? 'item-row active' : 'item-row'}
      id={optionId ?? (tabId === undefined ? undefined : 'tab-' + tabId)}
      role={optionId ? 'option' : undefined}
      aria-selected={optionId ? !!active : undefined}
      data-entry-id={optionId ? undefined : getEntryIdentity(entry)}
      aria-description={optionId ? undefined : entry.url}
      tabIndex={optionId ? undefined : 0}
      onClick={open}
      onMouseDown={(event) => {
        if (event.button === 1) event.preventDefault();
      }}
      onAuxClick={(event) => {
        if (event.button !== 1) return;
        event.preventDefault();
        onOpen(entry, { openInNewTab: true });
      }}
      onKeyDown={(event) => {
        if (optionId || isComposing(event)) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          open(event);
        }
      }}
    >
      <Favicon url={entry.url} fallback={fallback} />
      <span class="item-main">
        <span class="item-title">{entry.title}</span>
        <span class="item-url">{formatHost(entry.url, { decodePath: !optionId })}</span>
      </span>
      {optionId && <span class={'badge ' + badge.cls}>{t(badge.ja, badge.label)}</span>}
      {tabId !== undefined && onClose && (
        <button
          type="button"
          class="close-btn"
          id={'close-tab-' + tabId}
          title={t('タブを閉じる', 'Close tab')}
          aria-label={t(entry.title + ' を閉じる', 'Close ' + entry.title)}
          onClick={(event) => {
            event.stopPropagation();
            onClose(tabId);
          }}
          onMouseDown={stopPropagation}
          onAuxClick={stopPropagation}
          onKeyDown={stopPropagation}
        >
          ×
        </button>
      )}
    </li>
  );
}

function BookmarkPill({ item, onOpen }: { item: BookmarkBarItem; onOpen: OpenEntry }) {
  const { title, url } = item;
  const enabled = isNavigableUrl(url);
  // Web links retain native browser behavior. Internal and file links use extension APIs.
  const intercept = enabled && !isHttpUrl(url);
  const open = (openInNewTab: boolean) =>
    onOpen({ kind: 'bookmark', title, url }, { openInNewTab });
  return (
    <a
      class="bm-pill"
      href={enabled ? url : undefined}
      aria-disabled={enabled ? undefined : true}
      aria-description={url}
      onClick={(event) => {
        if (!intercept || (!isFileUrl(url) && (event.shiftKey || event.altKey))) return;
        event.preventDefault();
        open(event.ctrlKey || event.metaKey);
      }}
      onAuxClick={(event) => {
        if (!intercept || event.button !== 1) return;
        event.preventDefault();
        open(true);
      }}
    >
      <Favicon url={url} />
      <span>{title}</span>
    </a>
  );
}

export function BookmarksBar({
  items,
  onOpen,
}: {
  items: ReadonlySignal<readonly BookmarkBarItem[]>;
  onOpen: OpenEntry;
}) {
  return (
    <nav
      id="bookmarks-bar"
      class="bookmarks-bar"
      aria-label={t('ブックマークバー', 'Bookmarks bar')}
    >
      {items.value.map((item) => (
        <BookmarkPill key={item.id} item={item} onOpen={onOpen} />
      ))}
    </nav>
  );
}
