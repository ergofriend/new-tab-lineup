import { describe, expect, it, vi } from 'vitest';
import {
  handleSearchShortcut,
  type SearchInputLike,
  type ShortcutEventLike,
  type ShortcutTargetLike,
} from '../ui/shortcuts';

type KeyPress = Partial<Omit<ShortcutEventLike, 'preventDefault'>> & {
  key: string;
  value?: string;
  isDialogOpen?: boolean;
};

function press({ value = '', isDialogOpen = false, target, ...key }: KeyPress) {
  const searchInput = {
    value,
    focus: vi.fn<() => void>(),
    select: vi.fn<() => void>(),
    setSelectionRange: vi.fn<(start: number, end: number) => void>(),
    dispatchEvent: vi.fn<SearchInputLike['dispatchEvent']>(() => true),
  } satisfies SearchInputLike;
  const event = {
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target: target ?? { tagName: 'BODY' },
    ...key,
    preventDefault: vi.fn<() => void>(),
  };
  const handled = handleSearchShortcut(event, {
    searchInput,
    activeElement: target ?? null,
    isDialogOpen,
  });
  return { searchInput, handled, preventDefault: event.preventDefault };
}

function expectFocused(key: KeyPress) {
  const { searchInput, handled, preventDefault } = press(key);
  expect(handled).toBe(true);
  expect(preventDefault).toHaveBeenCalledOnce();
  expect(searchInput.focus).toHaveBeenCalledOnce();
  return searchInput;
}

describe('shortcuts', () => {
  it('focuses and selects the search input on Cmd+K and Ctrl+K', () => {
    for (const modifier of [{ metaKey: true }, { ctrlKey: true }]) {
      const input = expectFocused({ key: 'k', ...modifier, value: 'existing' });
      expect(input.select).toHaveBeenCalledOnce();
    }
  });

  it('focuses search input on slash without inserting slash', () => {
    const input = expectFocused({ key: '/' });
    expect(input.value).toBe('');
    expect(input.dispatchEvent).not.toHaveBeenCalled();
  });

  it('focuses and appends typed printable characters while triggering input event', () => {
    const input = expectFocused({ key: 'g' });
    expect(input.value).toBe('g');
    expect(input.setSelectionRange).toHaveBeenCalledWith(1, 1);
    expect(input.dispatchEvent).toHaveBeenCalledOnce();
    expect(input.dispatchEvent.mock.calls[0][0].type).toBe('input');
  });

  const editableTargets: ShortcutTargetLike[] = [
    { tagName: 'INPUT' },
    { tagName: 'TEXTAREA' },
    { tagName: 'SELECT' },
    { tagName: 'DIV', isContentEditable: true },
  ];
  const ignored: [name: string, keys: KeyPress[]][] = [
    [
      'ignores Cmd/Ctrl+Shift+K so browser DevTools shortcuts remain intact',
      [
        { key: 'K', ctrlKey: true, shiftKey: true },
        { key: 'K', metaKey: true, shiftKey: true },
      ],
    ],
    [
      'ignores Space so scrolling and button activation are not hijacked',
      [{ key: ' ', keyCode: 32 }],
    ],
    [
      'ignores events during IME composition',
      [
        { key: 'a', isComposing: true },
        { key: 'Process', keyCode: 229 },
        { key: 'a', keyCode: 229 },
        { key: 'k', metaKey: true, isComposing: true },
      ],
    ],
    [
      'ignores shortcuts while a dialog is open',
      [
        { key: 'k', ctrlKey: true, isDialogOpen: true },
        { key: 'a', isDialogOpen: true },
      ],
    ],
    [
      'ignores type-to-search and slash when focus is inside another input, select, textarea, or contenteditable',
      editableTargets.flatMap((target) => [
        { key: 'x', target },
        { key: '/', target },
      ]),
    ],
    [
      'ignores modified keys (Ctrl/Meta/Alt) other than Cmd/Ctrl+K',
      [
        { key: 'c', ctrlKey: true },
        { key: 'v', metaKey: true },
        { key: 'a', altKey: true },
      ],
    ],
  ];

  it.each(ignored)('%s', (_name, keys) => {
    for (const key of keys) {
      const { searchInput, handled, preventDefault } = press(key);
      expect(handled).toBe(false);
      expect(preventDefault).not.toHaveBeenCalled();
      expect(searchInput.focus).not.toHaveBeenCalled();
      expect(searchInput.dispatchEvent).not.toHaveBeenCalled();
      expect(searchInput.value).toBe(key.value ?? '');
    }
  });
});
