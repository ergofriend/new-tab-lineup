import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { getEntryIdentity } from '@/shared/entries';
import { EntryRow, getSearchOptionId } from '../../ui/entry-row';
import { messages } from '../../ui/language';
import type { Search } from './search-state';

export function SearchBox({ search, children }: { search: Search; children: ComponentChildren }) {
  const view = search.view.value;
  const label = messages.value.results.label;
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
          onKeyDown={search.onKeyDown}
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
  const { heading, hint, empty, searching } = messages.value.results;
  const waiting = view?.historyPending && !view.results.length;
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
        <span>{heading}</span>
        <span class="hint">{hint}</span>
      </div>
      <ul
        id="search-results-list"
        ref={list}
        class="item-list"
        role="listbox"
        aria-label={heading}
        aria-busy={waiting}
      >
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
            {waiting ? searching : empty}
          </li>
        )}
      </ul>
    </section>
  );
}
