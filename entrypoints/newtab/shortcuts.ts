export interface ShortcutTargetLike {
  readonly tagName?: string;
  readonly isContentEditable?: boolean;
  getAttribute?(name: string): string | null;
  closest?(selector: string): unknown;
}

export interface ShortcutEventLike {
  key: string;
  keyCode?: number;
  isComposing?: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  target: EventTarget | ShortcutTargetLike | null;
  preventDefault(): void;
}

export interface SearchInputLike {
  value: string;
  focus(): void;
  select(): void;
  setSelectionRange?(start: number, end: number): void;
  dispatchEvent(event: Event): boolean;
}

export interface SearchShortcutContext {
  searchInput: SearchInputLike;
  activeElement: EventTarget | ShortcutTargetLike | null;
  isDialogOpen: boolean;
}

// Some browsers report the IME process key before isComposing becomes true.
export function isComposing(event: Pick<ShortcutEventLike, 'isComposing' | 'keyCode'>) {
  return event.isComposing || event.keyCode === 229;
}

export function isEditableTarget(target: EventTarget | ShortcutTargetLike | null): boolean {
  if (!target || typeof target !== 'object') return false;
  if ('isContentEditable' in target && target.isContentEditable === true) {
    return true;
  }
  if ('tagName' in target && typeof target.tagName === 'string') {
    const tag = target.tagName.toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      return true;
    }
  }
  if (
    'getAttribute' in target &&
    typeof target.getAttribute === 'function' &&
    target.getAttribute('contenteditable') !== null &&
    target.getAttribute('contenteditable') !== 'false'
  ) {
    return true;
  }
  return false;
}

function isInOpenDialog(target: EventTarget | ShortcutTargetLike | null): boolean {
  if (
    target &&
    typeof target === 'object' &&
    'closest' in target &&
    typeof target.closest === 'function'
  ) {
    return Boolean(target.closest('dialog[open]'));
  }
  return false;
}

/**
 * Handles Cmd/Ctrl+K, `/`, and type-to-search shortcuts.
 * Returns true if the event was handled.
 */
export function handleSearchShortcut(
  event: ShortcutEventLike,
  context: SearchShortcutContext,
): boolean {
  if (isComposing(event) || context.isDialogOpen || isInOpenDialog(event.target)) {
    return false;
  }

  const { searchInput, activeElement } = context;

  // Cmd+K / Ctrl+K focuses and selects the search input from anywhere outside dialogs.
  if (
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === 'k'
  ) {
    event.preventDefault();
    searchInput.focus();
    searchInput.select();
    return true;
  }

  if (
    activeElement === searchInput ||
    isEditableTarget(event.target) ||
    isEditableTarget(activeElement)
  ) {
    return false;
  }

  if (event.ctrlKey || event.metaKey || event.altKey) {
    return false;
  }

  if (event.key === '/') {
    event.preventDefault();
    searchInput.focus();
    return true;
  }

  // Printable single character (excluding Space so scrolling / button activation still works).
  if (event.key.length === 1 && event.key !== ' ') {
    event.preventDefault();
    searchInput.focus();
    const nextValue = searchInput.value + event.key;
    searchInput.value = nextValue;
    searchInput.setSelectionRange?.(nextValue.length, nextValue.length);
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }

  return false;
}
