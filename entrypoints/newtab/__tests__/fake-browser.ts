import { afterEach, beforeEach, vi } from 'vitest';
import { fakeBrowser as source } from 'wxt/testing/fake-browser';
import type { BookmarkFolder, BookmarkNode } from '@/shared/browser/bookmarks';

// Vitest takes the last overload. WXT 0.21 puts the void callback signatures
// last, including two for tabs.update. Select the Promise signature for spies.
type PromiseMethod<F> = F extends {
  (...args: infer A): infer R;
  (...args: never[]): unknown;
  (...args: never[]): unknown;
}
  ? [R] extends [Promise<unknown>]
    ? (...args: A) => R
    : F
  : F;
type SpyApi<T> = { [K in keyof T]: PromiseMethod<T[K]> };
type Fake = typeof source;
type APIs = 'runtime' | 'tabs' | 'windows' | 'sessions' | 'bookmarks' | 'history' | 'topSites';

export function useFakeBrowser() {
  const browser: Omit<Fake, APIs> & { [K in APIs]: SpyApi<Fake[K]> } = source;
  beforeEach(() => browser.reset());
  // WXT resets browser state but leaves Vitest's method replacements in place.
  afterEach(() => vi.restoreAllMocks());
  return browser;
}

export const tabDefaults = {
  active: false,
  highlighted: false,
  incognito: false,
  pinned: false,
  index: 0,
  windowId: 1,
  frozen: false,
  autoDiscardable: true,
  discarded: false,
  groupId: -1,
  selected: false,
  lastAccessed: 0,
};

export const mockTab = { ...tabDefaults, id: 1, active: true };
export const mockWindow = { id: 1, focused: true, incognito: false, alwaysOnTop: false };

export function bookmark(id: string, title: string, url: string) {
  return { id, title, url, syncing: false } satisfies BookmarkNode;
}

export function folder(id: string, children: BookmarkNode[] = [], title = id): BookmarkFolder {
  return { id, title, children, syncing: false };
}
