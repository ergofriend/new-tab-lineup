import type { ReadonlySignal } from '@preact/signals';
import { displayLanguage, t } from './language';
import {
  getRequiredElement,
  getSearchOptionId,
  renderEntryList,
  updateActiveSearchResult,
  type RowRenderOptions,
} from './render';
import { createRequestGuard, debounce } from './scheduling';
import {
  buildUnifiedSearchResults,
  findEntryIndex,
  getEntryIdentity,
  type SearchSources,
} from './search';
import { searchHistory } from './services/browser-data';
import type { HistoryEntry, UnifiedEntry } from './types';

interface SearchBoxOptions {
  input: HTMLInputElement;
  grid: HTMLElement;
  savedSection: HTMLElement;
  sources: ReadonlySignal<SearchSources>;
  onOpen: RowRenderOptions['onOpen'];
}

interface SearchView {
  readonly query: string;
  readonly results: readonly UnifiedEntry[];
  readonly activeIndex: number;
}

export function bindSearchBox({ input, grid, savedSection, onOpen, sources }: SearchBoxOptions) {
  const section = getRequiredElement('search-results-section', HTMLElement);
  const list = getRequiredElement('search-results-list', HTMLUListElement);
  const historyReads = createRequestGuard();
  const typing = debounce(refresh, 60);
  let view: SearchView | undefined;

  function showResults(visible: boolean) {
    section.classList.toggle('hidden', !visible);
    grid.classList.toggle('hidden', visible);
    savedSection.hidden = visible;
    input.setAttribute('aria-expanded', String(visible));
  }

  function clear() {
    typing.cancel();
    historyReads.invalidate();
    input.value = '';
    view = undefined;
    showResults(false);
    list.replaceChildren();
    input.removeAttribute('aria-activedescendant');
  }

  function render(query: string, historyEntries: readonly HistoryEntry[]) {
    const previous = view?.query === query ? view : undefined;
    const previousIndex = previous?.activeIndex ?? 0;
    const selected = previous?.results[previousIndex];
    const results = buildUnifiedSearchResults({ ...sources.value, query, historyEntries });
    const activeIndex = selected
      ? findEntryIndex(results, getEntryIdentity(selected), previousIndex)
      : 0;
    view = { query, results, activeIndex };
    renderEntryList(
      list,
      null,
      results,
      t('一致する項目がありません', 'No matches'),
      (_, index) => ({
        showBadge: true,
        isActive: index === activeIndex,
        optionId: getSearchOptionId(index),
        onOpen,
      }),
    );
    if (results.length) input.setAttribute('aria-activedescendant', getSearchOptionId(activeIndex));
    else input.removeAttribute('aria-activedescendant');
  }

  function redraw() {
    // Keep visible history matches while refreshing. A hidden duplicate of a
    // renamed tab must not become a selectable match for its old title.
    if (view)
      render(
        view.query,
        view.results.filter((entry) => entry.kind === 'history'),
      );
  }

  async function refreshHistory(query: string) {
    const isCurrent = historyReads.begin();
    const history = await searchHistory(query);
    if (isCurrent() && query === input.value.trim()) render(query, history);
  }

  function refresh() {
    typing.cancel();
    const query = input.value.trim();
    if (!query) {
      clear();
      return;
    }
    if (query === view?.query) redraw();
    else {
      showResults(true);
      render(query, []);
    }
    void refreshHistory(query);
  }

  input.closest('.search-box')?.addEventListener('mousedown', (event) => {
    if (
      event.target === input ||
      (event.target instanceof Element && event.target.closest('button'))
    )
      return;
    event.preventDefault();
    input.focus();
  });
  input.addEventListener('input', () => {
    if (input.value.trim()) typing.schedule();
    else clear();
  });

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter' && document.activeElement === input) {
      const value = input.value.trim();
      if (!value) return;
      event.preventDefault();
      // Flush debounced input synchronously before reading the selected row.
      if (value !== view?.query) refresh();
      const target = view?.results[view.activeIndex];
      if (target) onOpen(target, { openInNewTab: event.ctrlKey || event.metaKey });
      return;
    }
    if (!view?.results.length || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    event.preventDefault();
    const { activeIndex: previous, results } = view;
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const activeIndex = (previous + step + results.length) % results.length;
    view = { ...view, activeIndex };
    updateActiveSearchResult(list, input, previous, activeIndex);
  }

  // A translation should keep the selection and never start another history read.
  displayLanguage.subscribe(redraw);
  sources.subscribe(() => {
    if (input.value.trim()) refresh();
  });

  return { clear, handleKeydown };
}
