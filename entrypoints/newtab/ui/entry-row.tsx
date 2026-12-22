import { getEntryIdentity, type EntryKind, type UnifiedEntry } from '@/shared/entries';
import { formatHost } from '@/shared/urls';
import type { OpenEntry } from './actions';
import { Favicon } from './favicon';
import { t } from './language';
import { isComposing } from './shortcuts';

const BADGE_META: Record<EntryKind, { cls: string; label: string; ja: string }> = {
  tab: { cls: 'badge-tab', label: 'Tab', ja: 'タブ' },
  closed: { cls: 'badge-closed', label: 'Closed', ja: '最近閉じたタブ' },
  bookmark: { cls: 'badge-bm', label: 'Bookmark', ja: 'ブックマーク' },
  history: { cls: 'badge-hist', label: 'History', ja: '履歴' },
  top: { cls: 'badge-hist', label: 'Top', ja: 'よく見るサイト' },
};

export function getSearchOptionId(index: number): string {
  return `search-option-${index}`;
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
