import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  fetchBookmarkIndex,
  fetchBookmarks,
  flattenBookmarks,
  type BookmarkNode,
} from '@/shared/browser/bookmarks';
import { bookmarkShortcut } from '@/shared/browser/runtime';
import { loadLegacyFolders, deleteLegacyFolder } from '../features/bookmarks/legacy-storage';
import { loadPageLimit, savePageLimit } from '../features/settings/page-limit';
import { bookmark, folder, useFakeBrowser } from './fake-browser';

const fakeBrowser = useFakeBrowser();
const getItem = vi.fn<(key: string) => string | null>();
const setItem = vi.fn<(key: string, value: string) => void>();
beforeEach(() => {
  getItem.mockReset().mockReturnValue(null);
  setItem.mockReset();
  // fake-browser 2 exposes getKeys but throws until an implementation is supplied.
  const local = fakeBrowser.storage.local;
  if (typeof Reflect.get(local, 'getKeys') === 'function') {
    Object.defineProperty(local, 'getKeys', {
      configurable: true,
      value: async () => Object.keys(await local.get(null)),
    });
  }
  vi.stubGlobal('window', { localStorage: { getItem, setItem } });
});
afterEach(() => {
  Reflect.deleteProperty(fakeBrowser.storage.local, 'getKeys');
  vi.unstubAllGlobals();
});

const old = { id: 'a', name: '資料', tabs: [{ title: '見本', url: 'https://example.org/' }] };
function mockLocks() {
  vi.stubGlobal('navigator', {
    locks: { request: (_key: string, run: () => Promise<void>) => run() },
  });
}
it('uses storage keys, not record ids, and never rewrites shared order or unrelated records', async () => {
  mockLocks();
  const local = fakeBrowser.storage.local;
  const keep = { 'saved-folder-order': ['b', 'a'], unrelated: 1, 'saved-category:a': old };
  await local.set({ ...keep, 'saved-category:b': old });
  const { folders } = await loadLegacyFolders();
  expect(folders.map((f) => f.id)).toEqual(['b', 'a']);
  await deleteLegacyFolder(folders[0]);
  expect(await local.get(null)).toEqual(keep);
  expect((await loadLegacyFolders()).folders).toHaveLength(1);
});
it('refuses stale deletion and preserves unreadable values unless explicitly selected', async () => {
  mockLocks();
  const local = fakeBrowser.storage.local;
  await local.set({ 'saved-category:a': old, 'saved-category:b': 'broken' });
  const { folders } = await loadLegacyFolders();
  expect(folders[1]?.incomplete).toBe(true);
  await local.set({ 'saved-category:a': { ...old, name: '変更' } });
  await expect(deleteLegacyFolder(folders[0])).rejects.toThrow('Folder changed');
  expect(await local.get(null)).toEqual({
    'saved-category:a': { ...old, name: '変更' },
    'saved-category:b': 'broken',
  });
});
it('keeps valid tabs in malformed legacy folders without rewriting the stored record', async () => {
  const local = fakeBrowser.storage.local;
  const stored = {
    ...old,
    tabs: [
      null,
      [],
      { url: 42 },
      { url: ' ' },
      ...old.tabs,
      { title: false, url: 'file:///notes' },
    ],
  };
  await local.set({ 'saved-category:a': stored });
  const { folders, failed } = await loadLegacyFolders();
  expect(failed).toBe(false);
  expect(folders[0]).toMatchObject({
    incomplete: true,
    tabs: [...old.tabs, { title: '', url: 'file:///notes' }],
  });
  expect(await local.get(null)).toEqual({ 'saved-category:a': stored });
});

it('one unavailable store does not hide the other or rewrite broken JSON', async () => {
  const key = 'clean-new-tab:saved-category:old';
  vi.stubGlobal('window', { localStorage: { length: 1, key: () => key, getItem: () => '{' } });
  const local = fakeBrowser.storage.local;
  vi.spyOn(local, 'get').mockRejectedValue(new Error('read failed'));
  await local.set({ 'saved-category:a': old });
  const result = await loadLegacyFolders();
  expect(result.failed).toBe(true);
  expect(result.folders).toMatchObject([{ source: 'web', id: 'old', incomplete: true }]);
});
it('leaves the row count up to the active preset when neither store has a preference', async () => {
  expect(await loadPageLimit()).toBeUndefined();
  expect(setItem).not.toHaveBeenCalled();
  expect(await fakeBrowser.storage.local.get(null)).toEqual({});
});
it.each([
  [0, 5],
  ['all', 10],
  [3, 3],
  [10, 10],
  [-1, 5],
] as const)('reads %s as %s visible rows without changing storage', async (stored, rows) => {
  await fakeBrowser.storage.local.set({ 'saved-page-limit': stored });
  expect(await loadPageLimit()).toBe(rows);
  expect(await fakeBrowser.storage.local.get(null)).toEqual({ 'saved-page-limit': stored });
});
it('reads only display preferences and leaves legacy records intact', async () => {
  const legacy = {
    'saved-category:old': { name: '旧', tabs: [] },
    'saved-folder-order': ['old'],
    'saved-contents': 'single',
  };
  await fakeBrowser.storage.local.set(legacy);
  expect(await loadPageLimit()).toBe(5);
  await savePageLimit(3);
  expect(await loadPageLimit()).toBe(3);
  expect(await fakeBrowser.storage.local.get(null)).toEqual({ ...legacy, 'saved-page-limit': 3 });
  expect(setItem).not.toHaveBeenCalled();
});
it('keeps a pre-existing local limit when extension storage becomes available', async () => {
  getItem.mockImplementation((key) => (key === 'clean-new-tab:saved-page-limit' ? '10' : null));
  expect(await loadPageLimit()).toBe(10);
  await savePageLimit(5);
  expect(setItem).toHaveBeenCalledWith('clean-new-tab:saved-page-limit', '5');
});
it('uses extension storage for row limits when access to Web Storage is denied', async () => {
  const local = fakeBrowser.storage.local;
  await local.set({ 'saved-page-limit': 10 });
  vi.stubGlobal('window', {
    get localStorage() {
      throw new DOMException('Storage unavailable', 'SecurityError');
    },
  });
  expect(await loadPageLimit()).toBe(10);
  await savePageLimit(3);
  expect(await loadPageLimit()).toBe(3);
  expect(await local.get('saved-page-limit')).toEqual({ 'saved-page-limit': 3 });
});
it('reads the existing web preference even if extension storage rejects reads', async () => {
  getItem.mockReturnValue('3');
  vi.spyOn(fakeBrowser.storage.local, 'get').mockRejectedValue(new Error('unavailable'));
  expect(await loadPageLimit()).toBe(3);
});
it('does not silently replace a failed read with the default row count', async () => {
  getItem.mockImplementation(() => {
    throw new Error('Web Storage unavailable');
  });
  vi.spyOn(fakeBrowser.storage.local, 'get').mockRejectedValue(new Error('unavailable'));
  await expect(loadPageLimit()).rejects.toThrow('unavailable');
});
it('does not write a shadowed extension value if the authoritative web write fails', async () => {
  getItem.mockReturnValue('10');
  setItem.mockImplementation(() => {
    throw new Error('quota');
  });
  await expect(savePageLimit(3)).rejects.toThrow('quota');
  expect(await fakeBrowser.storage.local.get(null)).toEqual({});
});
it('uses the legacy always mode only when the row setting is absent', async () => {
  const local = fakeBrowser.storage.local;
  await local.set({ 'saved-contents': 'always' });
  expect(await loadPageLimit()).toBe(10);
  // The fake storage area deletes null on write, so provide the stored record directly.
  const area: { get(keys: string[]): Promise<Record<string, unknown>> } = local;
  vi.spyOn(area, 'get').mockResolvedValueOnce({
    'saved-page-limit': null,
    'saved-contents': 'always',
  });
  expect(await loadPageLimit()).toBe(5);
  await local.set({ 'saved-page-limit': 3 });
  expect(await loadPageLimit()).toBe(3);
  expect(setItem).not.toHaveBeenCalled();
});
it('ignores malformed local JSON without rewriting either storage area', async () => {
  getItem.mockReturnValue('{');
  const data = { 'saved-page-limit': 10, 'saved-contents': 'single' };
  await fakeBrowser.storage.local.set(data);
  expect(await loadPageLimit()).toBe(10);
  expect(await fakeBrowser.storage.local.get(null)).toEqual(data);
  expect(setItem).not.toHaveBeenCalled();
});
it.each(['mac', 'win', 'linux'] as const)('shows the Firefox shortcut on %s', async (os) => {
  vi.spyOn(fakeBrowser.runtime, 'getPlatformInfo').mockResolvedValue({ os, arch: 'x86-64' });
  expect(await bookmarkShortcut()).toBe(os === 'mac' ? '⌘ + Shift + O' : 'Ctrl + Shift + O');
});

it.each(['1', 'toolbar_____'])(
  'separates bar links, source folders and nested search for %s',
  async (id) => {
    const link = bookmark('link', 'Bar', 'https://example.com/');
    const deep = bookmark('deep', 'Deep', 'https://example.org/');
    const tree = [
      folder('root', [
        folder('other', [folder('empty')]),
        folder(id, [link, folder('work', [folder('nested', [deep])])]),
      ]),
    ];
    const getTree = vi.spyOn(fakeBrowser.bookmarks, 'getTree').mockResolvedValue(tree);
    const result = await fetchBookmarks();
    expect(getTree).toHaveBeenCalledTimes(1);
    expect(result.bookmarksBar).toEqual([{ id: 'link', title: 'Bar', url: link.url }]);
    expect(result.folders.map((item) => item.folder.id)).toEqual(['empty', 'work']);
    expect(result.allBookmarks.map((item) => item.title)).toEqual(['Bar', 'Deep']);
    expect(await fetchBookmarkIndex()).toEqual(result.allBookmarks);
    expect(getTree).toHaveBeenCalledTimes(2);
  },
);
it('searches a deeply nested tree without recursive calls', () => {
  let node: BookmarkNode = bookmark('end', 'end', 'https://example.org/');
  for (let i = 0; i < 12000; i++) node = folder(String(i), [node]);
  expect(flattenBookmarks([node])).toHaveLength(1);
});
