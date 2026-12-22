import { computed, signal, type ReadonlySignal } from '@preact/signals';
import { createRef } from 'preact';
import { searchHistory } from '@/shared/browser/history';
import {
  findEntryIndex,
  getEntryIdentity,
  type HistoryEntry,
  type UnifiedEntry,
} from '@/shared/entries';
import { createRequestGuard, debounce } from '@/shared/scheduling';
import { buildUnifiedSearchResults, type SearchSources } from '@/shared/search';
import type { OpenEntry } from '../../ui/actions';
import { displayLanguage } from '../../ui/language';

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

export type Search = ReturnType<typeof createSearch>;
