import { getEntryIdentity, type EntryKind, type UnifiedEntry } from '@/shared/entries';
import { formatHost } from '@/shared/urls';
import type { OpenEntry } from './actions';
import { Favicon } from './favicon';
import { messages } from './language';
import { isComposing } from './shortcuts';

const badgeClasses: Record<EntryKind, string> = {
  tab: 'badge-tab',
  closed: 'badge-closed',
  bookmark: 'badge-bm',
  history: 'badge-hist',
  top: 'badge-hist',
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
      {optionId && (
        <span class={'badge ' + badgeClasses[entry.kind]}>
          {messages.value.search.kinds[entry.kind]}
        </span>
      )}
      {tabId !== undefined && onClose && (
        <button
          type="button"
          class="close-btn"
          id={'close-tab-' + tabId}
          title={messages.value.dashboard.closeTab}
          aria-label={messages.value.dashboard.closeTabLabel(entry.title)}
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
