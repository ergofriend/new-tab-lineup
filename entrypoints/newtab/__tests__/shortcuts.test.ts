import { describe, expect, it, vi } from 'vitest';
import {
  handleSearchShortcut,
  type SearchInputLike,
  type ShortcutEventLike,
  type ShortcutTargetLike,
} from '../ui/shortcuts';

function createMockInput(initialValue = ''): SearchInputLike & {
  focus: ReturnType<typeof vi.fn<() => void>>;
  select: ReturnType<typeof vi.fn<() => void>>;
  setSelectionRange: ReturnType<typeof vi.fn<(start: number, end: number) => void>>;
  dispatchEvent: ReturnType<typeof vi.fn<(event: Event) => boolean>>;
} {
  return {
    value: initialValue,
    focus: vi.fn<() => void>(),
    select: vi.fn<() => void>(),
    setSelectionRange: vi.fn<(start: number, end: number) => void>(),
    dispatchEvent: vi.fn<(event: Event) => boolean>(() => true),
  };
}

function createEvent(
  overrides: Omit<Partial<ShortcutEventLike>, 'preventDefault'> = {},
): ShortcutEventLike & {
  preventDefault: ReturnType<typeof vi.fn<() => void>>;
} {
  return {
    key: 'a',
    keyCode: 65,
    isComposing: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target: { tagName: 'BODY' },
    preventDefault: vi.fn<() => void>(),
    ...overrides,
  };
}

describe('shortcuts', () => {
  it('focuses and selects the search input on Cmd+K and Ctrl+K', () => {
    for (const mod of [{ metaKey: true }, { ctrlKey: true }] as const) {
      const searchInput = createMockInput('existing');
      const event = createEvent({ key: 'k', ...mod });

      const handled = handleSearchShortcut(event, {
        searchInput,
        activeElement: null,
        isDialogOpen: false,
      });

      expect(handled).toBe(true);
      expect(event.preventDefault).toHaveBeenCalledOnce();
      expect(searchInput.focus).toHaveBeenCalledOnce();
      expect(searchInput.select).toHaveBeenCalledOnce();
    }
  });

  it('ignores Cmd/Ctrl+Shift+K so browser DevTools shortcuts remain intact', () => {
    const searchInput = createMockInput();
    const event = createEvent({ key: 'K', ctrlKey: true, shiftKey: true });

    const handled = handleSearchShortcut(event, {
      searchInput,
      activeElement: null,
      isDialogOpen: false,
    });

    expect(handled).toBe(false);
    expect(searchInput.focus).not.toHaveBeenCalled();
  });

  it('focuses search input on slash without inserting slash', () => {
    const searchInput = createMockInput();
    const event = createEvent({ key: '/' });

    const handled = handleSearchShortcut(event, {
      searchInput,
      activeElement: null,
      isDialogOpen: false,
    });

    expect(handled).toBe(true);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(searchInput.focus).toHaveBeenCalledOnce();
    expect(searchInput.value).toBe('');
  });

  it('focuses and appends typed printable characters while triggering input event', () => {
    const searchInput = createMockInput();
    const event = createEvent({ key: 'g' });

    const handled = handleSearchShortcut(event, {
      searchInput,
      activeElement: null,
      isDialogOpen: false,
    });

    expect(handled).toBe(true);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(searchInput.focus).toHaveBeenCalledOnce();
    expect(searchInput.value).toBe('g');
    expect(searchInput.setSelectionRange).toHaveBeenCalledWith(1, 1);
    expect(searchInput.dispatchEvent).toHaveBeenCalledOnce();
    expect(searchInput.dispatchEvent.mock.calls[0][0].type).toBe('input');
  });

  it('ignores Space so scrolling and button activation are not hijacked', () => {
    const searchInput = createMockInput();
    const event = createEvent({ key: ' ', keyCode: 32 });

    const handled = handleSearchShortcut(event, {
      searchInput,
      activeElement: null,
      isDialogOpen: false,
    });

    expect(handled).toBe(false);
    expect(searchInput.focus).not.toHaveBeenCalled();
    expect(searchInput.value).toBe('');
  });

  it('ignores events during IME composition', () => {
    const searchInput = createMockInput();
    const composing = createEvent({ key: 'a', isComposing: true });
    const processKey = createEvent({ key: 'Process', keyCode: 229 });
    const cmdKComposing = createEvent({ key: 'k', metaKey: true, isComposing: true });

    for (const ev of [composing, processKey, cmdKComposing]) {
      expect(
        handleSearchShortcut(ev, {
          searchInput,
          activeElement: null,
          isDialogOpen: false,
        }),
      ).toBe(false);
    }
    expect(searchInput.focus).not.toHaveBeenCalled();
  });

  it('ignores shortcuts while a dialog is open', () => {
    const searchInput = createMockInput();
    const cmdK = createEvent({ key: 'k', ctrlKey: true });
    const letter = createEvent({ key: 'a' });

    expect(
      handleSearchShortcut(cmdK, { searchInput, activeElement: null, isDialogOpen: true }),
    ).toBe(false);
    expect(
      handleSearchShortcut(letter, { searchInput, activeElement: null, isDialogOpen: true }),
    ).toBe(false);
    expect(searchInput.focus).not.toHaveBeenCalled();
  });

  it('ignores type-to-search and slash when focus is inside another input, select, textarea, or contenteditable', () => {
    const searchInput = createMockInput();
    const targets: ShortcutTargetLike[] = [
      { tagName: 'INPUT' },
      { tagName: 'TEXTAREA' },
      { tagName: 'SELECT' },
      { tagName: 'DIV', isContentEditable: true },
    ];

    for (const target of targets) {
      const letter = createEvent({ key: 'x', target });
      const slash = createEvent({ key: '/', target });

      expect(
        handleSearchShortcut(letter, { searchInput, activeElement: target, isDialogOpen: false }),
      ).toBe(false);
      expect(
        handleSearchShortcut(slash, { searchInput, activeElement: target, isDialogOpen: false }),
      ).toBe(false);
    }
    expect(searchInput.focus).not.toHaveBeenCalled();
  });

  it('ignores modified keys (Ctrl/Meta/Alt) other than Cmd/Ctrl+K', () => {
    const searchInput = createMockInput();
    const events = [
      createEvent({ key: 'c', ctrlKey: true }),
      createEvent({ key: 'v', metaKey: true }),
      createEvent({ key: 'a', altKey: true }),
    ];

    for (const ev of events) {
      expect(
        handleSearchShortcut(ev, { searchInput, activeElement: null, isDialogOpen: false }),
      ).toBe(false);
    }
    expect(searchInput.focus).not.toHaveBeenCalled();
  });
});
