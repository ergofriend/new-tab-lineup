import { computed, signal, type ReadonlySignal } from '@preact/signals';
import { createRef, type ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { EntryRow, getSearchOptionId, type OpenEntry } from './entry-row';
import { displayLanguage, t } from './language';
import { createRequestGuard, debounce } from './scheduling';
import {
  buildUnifiedSearchResults,
  findEntryIndex,
  getEntryIdentity,
  type SearchSources,
} from './search';
import { searchHistory } from './services/browser-data';
import type { HistoryEntry, UnifiedEntry } from './types';

interface SearchView {
  readonly query: string;
  readonly results: readonly UnifiedEntry[];
  readonly activeIndex: number;
}

export function createSearch(sources: ReadonlySignal<SearchSources>, onOpen: OpenEntry) {
  const input = createRef<HTMLInputElement>();
  const view = signal<SearchView>();
  const historyReads = createRequestGuard();
  const typing = debounce(refresh, 60);
  const readQuery = () => input.current?.value.trim() ?? '';

  function clear() {
    typing.cancel();
    historyReads.invalidate();
    if (input.current) input.current.value = '';
    view.value = undefined;
  }

  function showMatches(query: string, historyEntries: readonly HistoryEntry[]) {
    const previous = view.peek();
    const selected = previous?.query === query ? previous.results[previous.activeIndex] : undefined;
    const results = buildUnifiedSearchResults({ ...sources.value, query, historyEntries });
    const activeIndex = selected
      ? findEntryIndex(results, getEntryIdentity(selected), previous?.activeIndex ?? 0)
      : 0;
    view.value = { query, results, activeIndex };
  }

  function refreshLocal(query: string) {
    const previous = view.peek();
    // A history match hidden behind a renamed tab must not resurface under its old title.
    const history =
      previous?.query === query ? previous.results.filter((entry) => entry.kind === 'history') : [];
    showMatches(query, history);
  }

  async function refreshHistory(query: string) {
    const isCurrent = historyReads.begin();
    const history = await searchHistory(query);
    if (isCurrent() && query === readQuery()) showMatches(query, history);
  }

  function refresh() {
    typing.cancel();
    const query = readQuery();
    if (!query) {
      clear();
      return;
    }
    refreshLocal(query);
    void refreshHistory(query);
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter' && document.activeElement === input.current) {
      const query = readQuery();
      if (!query) return;
      event.preventDefault();
      // Flush the pending input before reading the selected result, even before the next paint.
      if (query !== view.peek()?.query) refresh();
      const current = view.peek();
      const target = current?.results[current.activeIndex];
      if (target) onOpen(target, { openInNewTab: event.ctrlKey || event.metaKey });
      return;
    }
    const current = view.peek();
    if (!current?.results.length || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const count = current.results.length;
    view.value = { ...current, activeIndex: (current.activeIndex + step + count) % count };
  }

  // A language change updates localized session titles without another history read.
  displayLanguage.subscribe(() => {
    const current = view.peek();
    if (current) refreshLocal(current.query);
  });
  sources.subscribe(() => {
    if (readQuery()) refresh();
  });

  return {
    input,
    view,
    onOpen,
    clear,
    handleKeydown,
    visible: computed(() => !!view.value),
    onInput: () => {
      if (readQuery()) typing.schedule();
      else clear();
    },
  };
}

type Search = ReturnType<typeof createSearch>;

export function SearchBox({ search, children }: { search: Search; children: ComponentChildren }) {
  const view = search.view.value;
  const label = t('タブ、ブックマーク、履歴を検索', 'Search tabs, bookmarks, and history');
  return (
    <header class="search-wrap">
      <div
        class="search-box"
        onMouseDown={(event) => {
          if (
            event.target === search.input.current ||
            (event.target instanceof Element && event.target.closest('button'))
          )
            return;
          event.preventDefault();
          search.input.current?.focus();
        }}
      >
        <svg
          class="search-icon"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
        {/* Preact requires a list prop for a combobox. Suggestions use our ARIA listbox. */}
        <input
          id="search-input"
          ref={search.input}
          onInput={search.onInput}
          type="search"
          role="combobox"
          list={undefined}
          aria-label={label}
          placeholder={label + '…'}
          autocomplete="off"
          spellcheck={false}
          aria-autocomplete="list"
          aria-expanded={!!view}
          aria-controls="search-results-list"
          aria-activedescendant={
            view?.results.length ? getSearchOptionId(view.activeIndex) : undefined
          }
          autofocus
        />
        <div class="kbd-hints" aria-hidden="true">
          <kbd>/</kbd>
        </div>
      </div>
      {children}
    </header>
  );
}

export function SearchResults({ search }: { search: Search }) {
  const list = useRef<HTMLUListElement>(null);
  const view = search.view.value;
  const label = t('検索結果', 'Search results');
  useLayoutEffect(() => {
    if (view?.results.length)
      list.current?.children[view.activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [view?.activeIndex]);
  return (
    <section
      id="search-results-section"
      class={view ? 'search-results-section' : 'search-results-section hidden'}
    >
      <div class="section-header">
        <span>{label}</span>
        <span class="hint">
          {t('↑↓ 移動 · Enter 開く · Esc クリア', '↑↓ Navigate · Enter Open · Esc Clear')}
        </span>
      </div>
      <ul id="search-results-list" ref={list} class="item-list" role="listbox" aria-label={label}>
        {view?.results.map((entry, index) => (
          <EntryRow
            key={getEntryIdentity(entry)}
            entry={entry}
            onOpen={search.onOpen}
            optionId={getSearchOptionId(index)}
            active={index === view.activeIndex}
          />
        ))}
        {view && !view.results.length && (
          <li class="empty-state" role="presentation">
            {t('一致する項目がありません', 'No matches')}
          </li>
        )}
      </ul>
    </section>
  );
}
