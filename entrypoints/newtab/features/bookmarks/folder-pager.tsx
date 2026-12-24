import type { ReadonlySignal } from '@preact/signals';
import type { RefObject } from 'preact';
import { messages } from '../../ui/language';
import { BookmarkIcon } from './bookmark-icon';
import { goToPage } from './use-folder-grid';

interface Props {
  list: RefObject<HTMLUListElement | null>;
  page: ReadonlySignal<number>;
  pages: number;
}

export function FolderPager({ list, page, pages }: Props) {
  if (pages < 2) return null;
  const text = messages.value.bookmarks;
  const current = Math.max(1, Math.min(page.value, pages));
  const button = (target: number, label: string, icon?: 'up' | 'down') => {
    const disabled = target < 1 || target > pages;
    return (
      <button
        type="button"
        key={icon ?? target}
        class={icon ? undefined : 'page-dot'}
        aria-label={label}
        title={label}
        aria-controls="members-expanded"
        aria-current={target === current ? 'page' : undefined}
        aria-disabled={disabled || undefined}
        onClick={(event) => {
          if (!disabled && list.current) goToPage(list.current, target, event.detail === 0);
        }}
      >
        {icon && <BookmarkIcon name={icon} />}
      </button>
    );
  };

  return (
    <nav class="folder-pager" aria-label={text.pagination}>
      {pages <= 5 ? (
        Array.from({ length: pages }, (_, i) => button(i + 1, text.page(i + 1, pages)))
      ) : (
        <>
          {button(current - 1, text.previousPage, 'up')}
          <span
            class="page-fraction"
            aria-hidden="true"
            style={{ '--digits': String(pages).length + 'ch' }}
          >
            <b>{current}</b> / {pages}
          </span>
          {button(current + 1, text.nextPage, 'down')}
        </>
      )}
      <span class="sr-only" role="status">
        {text.page(current, pages)}
      </span>
    </nav>
  );
}
