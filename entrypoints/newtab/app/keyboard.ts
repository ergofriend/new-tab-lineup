import { handleSearchShortcut, isComposing } from '../ui/shortcuts';
import type { Page } from './page';

function inBookmarks(event: KeyboardEvent) {
  return event.target instanceof Element && !!event.target.closest('#saved-section');
}

export function bindPageShortcuts({ search, toasts }: Pick<Page, 'search' | 'toasts'>) {
  // Let a preview consume Escape first. Search and notifications get the next
  // chance before the key reaches a nested bookmark folder.
  function handleEscape(event: KeyboardEvent) {
    if (
      event.key !== 'Escape' ||
      event.defaultPrevented ||
      isComposing(event) ||
      document.querySelector('dialog[open]')
    )
      return;
    if (toasts.cancelSwipe()) event.preventDefault();
    else if (search.input.current?.value && !inBookmarks(event) && !toasts.hasFocus()) {
      search.clear();
      event.preventDefault();
    } else if (toasts.dismissFirst()) event.preventDefault();
  }

  function handleShortcuts(event: KeyboardEvent) {
    const searchInput = search.input.current;
    if (!searchInput || event.defaultPrevented || isComposing(event)) return;
    const isDialogOpen = !!document.querySelector('dialog[open]');
    if (
      isDialogOpen ||
      handleSearchShortcut(event, {
        searchInput,
        activeElement: document.activeElement,
        isDialogOpen,
      })
    )
      return;
    if (!inBookmarks(event)) search.handleKeydown(event);
  }

  document.addEventListener('keydown', handleEscape, { capture: true });
  document.addEventListener('keydown', handleShortcuts);
}
