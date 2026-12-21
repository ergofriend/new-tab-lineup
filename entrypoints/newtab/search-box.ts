import { t } from './language';
import {
  getRequiredElement,
  getSearchOptionId,
  renderEntryList,
  updateActiveSearchResult,
  type RowRenderOptions,
} from './render';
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
  onOpen: RowRenderOptions['onOpen'];
}

export function bindSearchBox({ input, grid, savedSection, onOpen }: SearchBoxOptions) {
  const section = getRequiredElement('search-results-section', HTMLElement);
  const list = getRequiredElement('search-results-list', HTMLUListElement);
  const sources: SearchSources = { openTabs: [], closedTabs: [], allBookmarks: [] };
  let query = '';
  let results: UnifiedEntry[] = [];
  let activeIndex = 0;
  let request = 0;
  let timer: number | undefined;

  function showResults(visible: boolean) {
    section.classList.toggle('hidden', !visible);
    grid.classList.toggle('hidden', visible);
    savedSection.hidden = visible;
    input.setAttribute('aria-expanded', String(visible));
  }

  function clear() {
    window.clearTimeout(timer);
    ++request;
    input.value = '';
    query = '';
    results = [];
    activeIndex = 0;
    showResults(false);
    list.replaceChildren();
    input.removeAttribute('aria-activedescendant');
  }

  function render(historyEntries: readonly HistoryEntry[]) {
    const selected = results[activeIndex];
    results = buildUnifiedSearchResults({ ...sources, query, historyEntries });
    activeIndex = selected ? findEntryIndex(results, getEntryIdentity(selected), activeIndex) : 0;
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
    if (query) render(results.filter((entry) => entry.kind === 'history'));
  }

  async function refresh() {
    window.clearTimeout(timer);
    const value = input.value.trim();
    if (!value) {
      clear();
      return;
    }
    const pending = ++request;
    if (value !== query) {
      query = value;
      results = [];
      showResults(true);
    }
    redraw();
    const history = await searchHistory(value);
    if (pending === request && value === input.value.trim()) render(history);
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
    window.clearTimeout(timer);
    if (!input.value.trim()) {
      clear();
      return;
    }
    timer = window.setTimeout(() => void refresh(), 60);
  });

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter' && document.activeElement === input) {
      const value = input.value.trim();
      if (!value) return;
      event.preventDefault();
      // Flush debounced input synchronously before reading the selected row.
      if (value !== query) void refresh();
      const target = results[activeIndex];
      if (target) onOpen(target, { openInNewTab: event.ctrlKey || event.metaKey });
      return;
    }
    if (!results.length || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    event.preventDefault();
    const previous = activeIndex;
    const step = event.key === 'ArrowDown' ? 1 : -1;
    activeIndex = (previous + step + results.length) % results.length;
    updateActiveSearchResult(list, input, previous, activeIndex);
  }

  function updateSources(changes: Partial<SearchSources>) {
    Object.assign(sources, changes);
    if (input.value.trim()) void refresh();
  }

  return { clear, handleKeydown, redraw, updateSources };
}
