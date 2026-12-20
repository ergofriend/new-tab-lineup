import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLanguage } from '../language';
import {
  cancelActiveToastSwipe,
  markToastRemoving,
  renderBookmarksBar,
  renderToastStack,
  type FileUrlToastItem,
  type StatusToastItem,
} from '../render';
import {
  computeSonnerSwipeOffset,
  createToastTimer,
  getSwipeDragThreshold,
  shouldDismissSonnerSwipe,
  TOAST_AUTO_DISMISS_MS,
  TOAST_COPIED_DISMISS_MS,
  upsertToastStack,
} from '../toast-timer';
import type { UnifiedEntry } from '../types';

type Listener = (event: Record<string, unknown>) => void;

class MockStyle {
  private values = new Map<string, string>();

  setProperty(name: string, value: string): void {
    this.values.set(name, value);
  }

  getPropertyValue(name: string): string {
    return this.values.get(name) ?? '';
  }

  removeProperty(name: string): void {
    this.values.delete(name);
  }
}

class MockElement {
  tagName: string;
  namespaceURI = 'http://www.w3.org/1999/xhtml';
  id = '';
  className = '';
  textContent = '';
  title = '';
  href = '';
  src = '';
  alt = '';
  loading = '';
  type = '';
  hidden = false;
  inert = false;
  offsetHeight = 64;
  dataset: Record<string, string> = {};
  style = new MockStyle();
  attributes = new Map<string, string>();
  children: MockElement[] = [];
  parent: MockElement | null = null;
  listeners = new Map<string, Listener[]>();
  capturedPointers = new Set<number>();
  focused = false;

  classList = {
    add: (...names: string[]) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const name of names) set.add(name);
      this.className = Array.from(set).join(' ');
    },
    remove: (...names: string[]) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const name of names) set.delete(name);
      this.className = Array.from(set).join(' ');
    },
    toggle: (name: string, force?: boolean) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      const enable = force ?? !set.has(name);
      if (enable) set.add(name);
      else set.delete(name);
      this.className = Array.from(set).join(' ');
      return enable;
    },
  };

  constructor(tagName: string, namespaceURI = 'http://www.w3.org/1999/xhtml') {
    this.tagName = tagName.toLowerCase();
    this.namespaceURI = namespaceURI;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
    if (name === 'class') this.className = value;
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  append(...nodes: (MockElement | MockFragment)[]): void {
    for (const node of nodes) {
      if (node instanceof MockFragment) {
        for (const child of node.children) {
          child.parent = this;
          this.children.push(child);
        }
      } else {
        node.parent = this;
        this.children.push(node);
      }
    }
  }

  appendChild(node: MockElement): MockElement {
    node.parent = this;
    this.children.push(node);
    return node;
  }

  replaceChildren(...nodes: (MockElement | MockFragment)[]): void {
    this.children = [];
    this.append(...nodes);
  }

  remove(): void {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter((child) => child !== this);
    this.parent = null;
  }

  addEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  dispatch(type: string, event: Record<string, unknown> = {}): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }

  setPointerCapture(pointerId: number): void {
    this.capturedPointers.add(pointerId);
  }

  hasPointerCapture(pointerId: number): boolean {
    return this.capturedPointers.has(pointerId);
  }

  releasePointerCapture(pointerId: number): void {
    this.capturedPointers.delete(pointerId);
  }

  getBoundingClientRect(): { width: number; height: number } {
    return { width: 356, height: this.offsetHeight };
  }

  contains(target: unknown): boolean {
    if (target === this) return true;
    return this.children.some((child) => child.contains(target));
  }

  querySelector(selector: string): MockElement | null {
    const className = selector.startsWith('.') ? selector.slice(1) : null;
    for (const child of this.children) {
      if (className && child.className.split(/\s+/).includes(className)) return child;
      if (!className && child.tagName === selector.toLowerCase()) return child;
      const nested = child.querySelector(selector);
      if (nested) return nested;
    }
    return null;
  }

  focus(): void {
    this.focused = true;
    mockDoc.activeElement = this;
  }

  closest(selector: string): MockElement | null {
    if (this.tagName === selector.toLowerCase()) return this;
    return this.parent?.closest(selector) ?? null;
  }
}

class MockFragment {
  children: MockElement[] = [];

  append(...nodes: MockElement[]): void {
    this.children.push(...nodes);
  }

  appendChild(node: MockElement): MockElement {
    this.children.push(node);
    return node;
  }
}

let rootContainer: MockElement;
let mockDoc: {
  body: MockElement;
  activeElement: MockElement | null;
  createElement: (tag: string) => MockElement;
  createElementNS: (ns: string, tag: string) => MockElement;
  createDocumentFragment: () => MockFragment;
};

const makeStackItem = (id: string, url: string) => ({ id, key: url, url });

describe('Sonner toast stack, swipe physics, and bookmarks bar', () => {
  beforeEach(() => {
    setLanguage('ja');
    rootContainer = new MockElement('ol');
    mockDoc = {
      body: rootContainer,
      activeElement: null,
      createElement: (tag: string) => new MockElement(tag),
      createElementNS: (ns: string, tag: string) => new MockElement(tag, ns),
      createDocumentFragment: () => new MockFragment(),
    };
    vi.stubGlobal('document', mockDoc);
    vi.stubGlobal('Element', MockElement);
  });

  afterEach(() => {
    setLanguage('ja');
    vi.unstubAllGlobals();
  });

  it('stacks distinct file:// URLs up to 3, deduplicates repeated URLs to the front, and evicts oldest', () => {
    let state = upsertToastStack([], makeStackItem('1', 'file:///a.html'));
    expect(state.items.map((i) => i.id)).toEqual(['1']);
    expect(state.evicted).toEqual([]);

    state = upsertToastStack(state.items, makeStackItem('2', 'file:///b.html'));
    expect(state.items.map((i) => i.id)).toEqual(['2', '1']);

    // Duplicate URL moves to index 0 without growing stack.
    state = upsertToastStack(state.items, makeStackItem('1-updated', 'file:///a.html'));
    expect(state.items.map((i) => i.id)).toEqual(['1-updated', '2']);
    expect(state.items.map((i) => i.key)).toEqual(['file:///a.html', 'file:///b.html']);
    expect(state.evicted).toEqual([]);

    state = upsertToastStack(state.items, makeStackItem('3', 'file:///c.html'));
    expect(state.items.map((i) => i.key)).toEqual([
      'file:///c.html',
      'file:///a.html',
      'file:///b.html',
    ]);

    // 4th distinct URL evicts oldest ('file:///b.html').
    state = upsertToastStack(state.items, makeStackItem('4', 'file:///d.html'));
    expect(state.items).toHaveLength(3);
    expect(state.items.map((i) => i.key)).toEqual([
      'file:///d.html',
      'file:///c.html',
      'file:///a.html',
    ]);
    expect(state.evicted.map((i) => i.key)).toEqual(['file:///b.html']);
  });

  it('computes Sonner swipe physics: 1:1 downward, capped tension upward, and distance/velocity dismiss', () => {
    expect(getSwipeDragThreshold('mouse')).toBe(6);
    expect(getSwipeDragThreshold('touch')).toBe(10);

    // Downward tracks 1:1
    expect(computeSonnerSwipeOffset(0)).toBe(0);
    expect(computeSonnerSwipeOffset(32)).toBe(32);

    // Upward applies Sonner's capped tension: delta / (1.5 + |delta| / 20)
    expect(computeSonnerSwipeOffset(-20)).toBeCloseTo(-20 / 2.5, 5);
    expect(computeSonnerSwipeOffset(-200)).toBeCloseTo(-200 / 11.5, 5);
    expect(computeSonnerSwipeOffset(-1000)).toBeGreaterThan(-20);
    expect(computeSonnerSwipeOffset(-1000)).toBeLessThan(-19);

    // Distance > 45px dismisses even when slow
    expect(shouldDismissSonnerSwipe({ deltaY: 46, durationMs: 1200, lastDirection: 'down' })).toBe(
      true,
    );
    expect(shouldDismissSonnerSwipe({ deltaY: 45, durationMs: 1200, lastDirection: 'down' })).toBe(
      false,
    );

    // Velocity > 0.11 px/ms dismisses even below 45px
    expect(shouldDismissSonnerSwipe({ deltaY: 24, durationMs: 150, lastDirection: 'down' })).toBe(
      true,
    );
    expect(shouldDismissSonnerSwipe({ deltaY: 15, durationMs: 200, lastDirection: 'down' })).toBe(
      false,
    );

    // Reversing direction upward right before release cancels dismiss
    expect(shouldDismissSonnerSwipe({ deltaY: 60, durationMs: 200, lastDirection: 'up' })).toBe(
      false,
    );
    expect(shouldDismissSonnerSwipe({ deltaY: -30, durationMs: 100, lastDirection: 'up' })).toBe(
      false,
    );
  });

  it('renders stacked Sonner toasts, updates text/copied state in-place, and supports close and swipe-to-dismiss', () => {
    const onCopy = vi.fn<(id: string) => void>();
    const onDismiss = vi.fn<(id: string, options?: { swipeOut?: boolean }) => void>();
    const onSwipeStart = vi.fn<() => void>();
    const onSwipeEnd = vi.fn<() => void>();

    const item1: FileUrlToastItem = {
      id: 't1',
      key: 'file:///C:/docs/a.html',
      urls: ['file:///C:/docs/a.html'],
      copied: false,
    };
    const item2: FileUrlToastItem = {
      id: 't2',
      key: 'file:///C:/docs/b.html\nfile:///C:/docs/c.html',
      urls: ['file:///C:/docs/b.html', 'file:///C:/docs/c.html'],
      copied: false,
    };

    renderToastStack(document.body, [item1, item2], {
      onCopy,
      onDismiss,
      onSwipeStart,
      onSwipeEnd,
    });

    expect(rootContainer.children).toHaveLength(2);
    const [li1, li2] = rootContainer.children;
    expect(li1.dataset.mounted).toBe('true');
    expect(li1.dataset.front).toBe('true');
    expect(li1.style.getPropertyValue('--index')).toBe('0');
    expect(li1.style.getPropertyValue('--z-index')).toBe('2');
    expect(li1.style.getPropertyValue('--offset')).toBe('0px');

    expect(li2.dataset.front).toBe('false');
    expect(li2.style.getPropertyValue('--index')).toBe('1');
    expect(li2.style.getPropertyValue('--z-index')).toBe('1');
    expect(li2.style.getPropertyValue('--offset')).toBe('78px');

    expect(li1.querySelector('.toast-message')?.textContent).toBe(
      'ブラウザの制限で file:// を直接開けません',
    );
    expect(li1.querySelector('.toast-url')?.textContent).toBe('file:///C:/docs/a.html');
    expect(li2.querySelector('.toast-message')?.textContent).toBe(
      'ブラウザの制限で 2 件の file:// を直接開けません',
    );
    expect(li2.querySelector('.toast-url')?.textContent).toBe('file:///C:/docs/b.html (ほか1件)');

    // Action button & circular close button preserve identity/focus across copy & language updates.
    const actionBtn = li1.querySelector('.toast-action-btn');
    const closeBtn = li1.querySelector('.toast-close-btn');
    expect(actionBtn?.type).toBe('button');
    expect(closeBtn?.type).toBe('button');
    const icon = closeBtn?.querySelector('svg');
    expect(icon?.getAttribute('viewBox')).toBe('0 0 12 12');
    expect(icon?.getAttribute('stroke-width')).toBe('1.5');
    expect(icon?.querySelector('path')?.getAttribute('d')).toBe('M3 3l6 6M9 3l-6 6');

    actionBtn?.focus();
    actionBtn?.dispatch('click', { stopPropagation: vi.fn<() => void>() });
    expect(onCopy).toHaveBeenCalledWith('t1');

    item1.copied = true;
    renderToastStack(document.body, [item1, item2], { onCopy, onDismiss });
    expect(li1.querySelector('.toast-action-btn')).toBe(actionBtn);
    expect(actionBtn?.textContent).toBe('コピー済み');
    expect(mockDoc.activeElement).toBe(actionBtn);

    // Language switch updates all visible toasts in-place.
    setLanguage('en');
    renderToastStack(document.body, [item1, item2], { onCopy, onDismiss });
    expect(li1.querySelector('.toast-message')?.textContent).toBe(
      'Browser restrictions prevent opening file:// links',
    );
    expect(actionBtn?.textContent).toBe('Copied');
    expect(li2.querySelector('.toast-message')?.textContent).toBe(
      'Browser restrictions prevent opening 2 file:// links',
    );
    expect(li2.querySelector('.toast-action-btn')?.textContent).toBe('Copy URLs');

    // Close button dismisses that toast.
    closeBtn?.dispatch('click', { stopPropagation: vi.fn<() => void>() });
    expect(onDismiss).toHaveBeenCalledWith('t1');

    // Downward swipe > 45px dismisses with swipeOut: true.
    li1.dispatch('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientY: 100 });
    li1.dispatch('pointermove', { pointerId: 1, pointerType: 'mouse', clientY: 112 });
    expect(li1.dataset.swiping).toBe('true');
    expect(onSwipeStart).toHaveBeenCalledTimes(1);
    li1.dispatch('pointermove', { pointerId: 1, pointerType: 'mouse', clientY: 160 });
    expect(li1.style.getPropertyValue('--swipe-y')).toBe('60px');
    li1.dispatch('pointerup', { pointerId: 1, pointerType: 'mouse', clientY: 160 });
    expect(onSwipeEnd).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenLastCalledWith('t1', { swipeOut: true });

    // Escape / cancelActiveToastSwipe cancels an active drag without dismissing.
    li2.dispatch('pointerdown', { pointerId: 2, pointerType: 'mouse', button: 0, clientY: 200 });
    li2.dispatch('pointermove', { pointerId: 2, pointerType: 'mouse', clientY: 220 });
    expect(li2.dataset.swiping).toBe('true');
    expect(cancelActiveToastSwipe(document.body)).toBe(true);
    expect(li2.dataset.swiping).toBe('false');
    expect(li2.style.getPropertyValue('--swipe-y')).toBe('0px');
    expect(cancelActiveToastSwipe(document.body)).toBe(false);
    li2.dispatch('pointerup', { pointerId: 2, pointerType: 'mouse', clientY: 280 });
    expect(onDismiss).not.toHaveBeenCalledWith('t2', { swipeOut: true });

    const removed = markToastRemoving(document.body, 't1', { swipeOut: true });
    expect(removed).toBe(li1);
    expect(markToastRemoving(document.body, 't1')).toBeNull();
    expect(li1.dataset.removed).toBe('true');
    expect(li1.dataset.swipeOut).toBe('true');
    expect(li1.inert).toBe(true);
  });

  it('renders status and error toasts with localized copy and hidden file action controls', () => {
    const onCopy = vi.fn<(id: string) => void>();
    const onDismiss = vi.fn<(id: string, options?: { swipeOut?: boolean }) => void>();

    const statusItem: StatusToastItem = {
      kind: 'status',
      id: 's1',
      key: 'status:default:Folder saved',
      messageJa: 'フォルダーを保存しました',
      messageEn: 'Folder saved',
      tone: 'default',
    };
    const errorItem: StatusToastItem = {
      kind: 'status',
      id: 's2',
      key: 'status:error:Could not delete the folder',
      messageJa: 'フォルダーを削除できませんでした',
      messageEn: 'Could not delete the folder',
      tone: 'error',
    };

    renderToastStack(document.body, [statusItem, errorItem], { onCopy, onDismiss });
    const [li1, li2] = rootContainer.children;

    expect(li1.dataset.tone).toBe('default');
    expect(li1.getAttribute('role')).toBe('status');
    expect(li1.querySelector('.toast-message')?.textContent).toBe('フォルダーを保存しました');
    expect(li1.querySelector('.toast-url')?.hidden).toBe(true);
    expect(li1.querySelector('.toast-action-btn')?.hidden).toBe(true);
    expect(li1.querySelector('.toast-icon')?.hidden).toBe(true);

    expect(li2.dataset.tone).toBe('error');
    expect(li2.getAttribute('role')).toBe('alert');
    expect(li2.querySelector('.toast-message')?.textContent).toBe(
      'フォルダーを削除できませんでした',
    );
    expect(li2.querySelector('.toast-icon')?.hidden).toBe(false);
    expect(li2.querySelector('.toast-icon')?.querySelector('svg')).not.toBeNull();

    setLanguage('en');
    renderToastStack(document.body, [statusItem, errorItem], { onCopy, onDismiss });
    expect(li1.querySelector('.toast-message')?.textContent).toBe('Folder saved');
    expect(li2.querySelector('.toast-message')?.textContent).toBe('Could not delete the folder');
  });

  it('intercepts Shift and Alt clicks on file:// bookmarks bar links to route through onOpen', () => {
    const onOpen = vi.fn<(entry: UnifiedEntry, options: { openInNewTab: boolean }) => void>();

    renderBookmarksBar(
      document.body,
      [
        { title: 'Local Report', url: 'file:///C:/docs/report.html' },
        { title: 'Chrome Settings', url: 'chrome://settings/' },
      ],
      onOpen,
    );

    const [fileAnchor, chromeAnchor] = rootContainer.children;

    const shiftPrevent = vi.fn<() => void>();
    fileAnchor.dispatch('click', {
      shiftKey: true,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      preventDefault: shiftPrevent,
    });
    expect(shiftPrevent).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenLastCalledWith(
      { kind: 'bookmark', title: 'Local Report', url: 'file:///C:/docs/report.html' },
      { openInNewTab: false },
    );

    const altPrevent = vi.fn<() => void>();
    fileAnchor.dispatch('click', {
      shiftKey: false,
      altKey: true,
      ctrlKey: false,
      metaKey: false,
      preventDefault: altPrevent,
    });
    expect(altPrevent).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(2);

    const chromeShiftPrevent = vi.fn<() => void>();
    chromeAnchor.dispatch('click', {
      shiftKey: true,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      preventDefault: chromeShiftPrevent,
    });
    expect(chromeShiftPrevent).not.toHaveBeenCalled();
    expect(onOpen).toHaveBeenCalledTimes(2);
  });
});

describe('createToastTimer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('auto-dismisses after 6000ms and resets cleanly when restarted for a new link or copy', () => {
    const onDismiss = vi.fn<() => void>();
    const timer = createToastTimer(onDismiss);

    timer.start(TOAST_AUTO_DISMISS_MS);
    vi.advanceTimersByTime(4000);
    expect(onDismiss).not.toHaveBeenCalled();

    timer.start(TOAST_AUTO_DISMISS_MS);
    vi.advanceTimersByTime(5999);
    expect(onDismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    timer.pause('hover');
    timer.resume('hover');
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    timer.start(TOAST_COPIED_DISMISS_MS);
    vi.advanceTimersByTime(1999);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  it('pauses across overlapping hover, focus, press, and hidden reasons and resumes from remaining time', () => {
    const onDismiss = vi.fn<() => void>();
    const timer = createToastTimer(onDismiss);

    timer.start(TOAST_AUTO_DISMISS_MS);
    vi.advanceTimersByTime(2500);
    expect(vi.getTimerCount()).toBe(1);

    timer.pause('hover');
    timer.pause('focus');
    timer.pause('press');
    vi.advanceTimersByTime(10000);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);

    timer.resume('press');
    timer.resume('hover');
    vi.advanceTimersByTime(5000);
    expect(onDismiss).not.toHaveBeenCalled();

    timer.pause('hidden');
    timer.resume('focus');
    vi.advanceTimersByTime(5000);
    expect(onDismiss).not.toHaveBeenCalled();

    timer.resume('hidden');
    vi.advanceTimersByTime(3499);
    expect(onDismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('stays paused when started while the document is hidden and clears interaction pauses on stop', () => {
    const onDismiss = vi.fn<() => void>();
    const timer = createToastTimer(onDismiss, ['hidden']);

    timer.start(TOAST_AUTO_DISMISS_MS);
    vi.advanceTimersByTime(10000);
    expect(onDismiss).not.toHaveBeenCalled();

    timer.pause('hover');
    timer.pause('focus');
    timer.stop();

    timer.resume('hidden');
    timer.start(TOAST_COPIED_DISMISS_MS);
    vi.advanceTimersByTime(2000);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
