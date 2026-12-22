import { fakeBrowser as source } from 'wxt/testing/fake-browser';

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
export const fakeBrowser: Omit<Fake, APIs> & { [K in APIs]: SpyApi<Fake[K]> } = source;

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
