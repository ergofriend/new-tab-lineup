import { handleSearchShortcut, isComposing } from '../ui/shortcuts';
import type { Page } from './page';

function inBookmarks(event: KeyboardEvent) {
  return event.target instanceof Element && !!event.target.closest('#saved-section');
}

function isOverlayOpen() {
  return !!document.querySelector('dialog[open], :popover-open');
}

function canDismiss(event: KeyboardEvent) {
  return (
    event.key === 'Escape' && !event.defaultPrevented && !isComposing(event) && !isOverlayOpen()
  );
}

export function bindPageShortcuts({
  search,
  toasts,
  bookmarks,
}: Pick<Page, 'search' | 'toasts' | 'bookmarks'>) {
  // On the overview, a URL preview can consume Escape before search or
  // notifications. The expanded view handles it during window capture.
  function handleEscape(event: KeyboardEvent) {
    if (!canDismiss(event)) return;
    if (toasts.cancelSwipe()) event.preventDefault();
    else if (search.input.current?.value && !inBookmarks(event) && !toasts.hasFocus()) {
      search.clear();
      event.preventDefault();
    } else if (toasts.dismissFirst()) event.preventDefault();
  }

  function handleShortcuts(event: KeyboardEvent) {
    const searchInput = bookmarks.folderSearch.current ?? search.input.current;
    if (!searchInput || event.defaultPrevented) return;
    handleSearchShortcut(event, {
      searchInput,
      activeElement: document.activeElement,
      isDialogOpen: isOverlayOpen(),
    });
  }

  // Closing the expanded folder also closes any URL preview inside it.
  window.addEventListener(
    'keydown',
    (event) => {
      if (!bookmarks.expanded.peek() || !canDismiss(event) || toasts.hasFocus()) return;
      event.preventDefault();
      if (!toasts.cancelSwipe()) bookmarks.expanded.value = undefined;
    },
    { capture: true },
  );
  document.addEventListener('keydown', handleEscape, { capture: true });
  document.addEventListener('keydown', handleShortcuts);
}
