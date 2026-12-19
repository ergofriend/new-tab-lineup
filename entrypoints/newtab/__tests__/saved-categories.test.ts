import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  onSavedCategoriesChanged,
  loadSavedCategories,
  moveCategory,
  saveCategory,
  removeCategory,
  renameCategory,
  addCategoryPage,
  changeCategoryPage,
  savePageLimit,
} from '../services/browser-data';

let storageAvailable = true;
vi.mock('wxt/browser', async () => {
  const { fakeBrowser: testBrowser } = await import('wxt/testing/fake-browser');
  return {
    browser: {
      get storage() {
        return storageAvailable ? testBrowser.storage : undefined;
      },
    },
  };
});

beforeEach(() => {
  fakeBrowser.reset();
  storageAvailable = true;
  const values = new Map<string, string>();
  const localStorage = {
    get length() {
      return values.size;
    },
    key(i: number) {
      return Array.from(values.keys())[i] ?? null;
    },
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    removeItem(key: string) {
      values.delete(key);
    },
  };
  vi.stubGlobal('window', Object.assign(new EventTarget(), { localStorage }));
});
afterEach(() => vi.unstubAllGlobals());
it('defaults to five pages per folder with independently expandable contents', async () => {
  expect(await loadSavedCategories()).toEqual({
    pageLimit: 5,
    categories: [],
  });
});
it.each([true, false])('ignores legacy folder visibility %s', async (value) => {
  await fakeBrowser.storage.local.set({ 'saved-show-all': value });
  expect((await loadSavedCategories()).pageLimit).toBe(5);
});
it.each([
  ['individual', 5],
  ['single', 0],
  ['always', 'all'],
  ['unknown', 5],
] as const)('migrates %s only when no page count exists', async (mode, expected) => {
  await fakeBrowser.storage.local.set({ 'saved-contents': mode });
  expect((await loadSavedCategories()).pageLimit).toBe(expected);
  await savePageLimit(5);
  expect((await loadSavedCategories()).pageLimit).toBe(5);
});
it.each([0, 3, 5, 10, 'all'] as const)('restores %s pages per folder', async (limit) => {
  await savePageLimit(limit);
  expect((await loadSavedCategories()).pageLimit).toBe(limit);
});
it('keeps concurrent saves separate and retains preference changes when deleting', async () => {
  const tabs = [{ title: 'Docs', url: 'https://example.org/' }];
  await Promise.all([saveCategory(' A ', tabs), saveCategory('B', tabs), savePageLimit('all')]);
  const state = await loadSavedCategories();
  expect(state.categories.map((category) => category.name).toSorted()).toEqual(['A', 'B']);
  await removeCategory(state.categories[0].id);
  expect(await loadSavedCategories()).toEqual({
    pageLimit: 'all',
    categories: [state.categories[1]],
  });
});
it('rejects empty categories', async () => {
  await expect(saveCategory('Empty', [])).rejects.toThrow(
    'A folder name and at least one tab are required',
  );
  expect((await loadSavedCategories()).categories).toEqual([]);
});

const names = async () => (await loadSavedCategories()).categories.map((folder) => folder.name);
it.each([true, false])(
  'preserves legacy order and appends after manual moves (%s)',
  async (available) => {
    storageAvailable = available;
    const tabs = [{ title: 'Map', url: 'https://example.org/' }];
    const legacy = Array.from({ length: 7 }, (_, i) => ({
      id: String(i),
      created: i,
      name: String(i),
      tabs,
    }));
    const records = Object.fromEntries(
      legacy.map((folder) => ['saved-category:' + folder.id, folder]),
    );
    if (available) await fakeBrowser.storage.local.set(records);
    else
      for (const [key, folder] of Object.entries(records))
        window.localStorage.setItem('clean-new-tab:' + key, JSON.stringify(folder));
    expect(await names()).toEqual(['6', '5', '4', '3', '2', '1', '0']);
    await moveCategory('6', '3');
    expect(await names()).toEqual(['5', '4', '3', '6', '2', '1', '0']);
    await moveCategory('2', '5');
    await removeCategory('4');
    await saveCategory('New', tabs);
    expect(await names()).toEqual(['2', '5', '3', '6', '1', '0', 'New']);
    await expect(moveCategory('4', '2')).rejects.toThrow('Folder not found');
    expect((await loadSavedCategories()).categories[0]).toEqual(legacy[2]);
  },
);

const read = async () => (await loadSavedCategories()).categories[0];

it.each([true, false])(
  'edits and removes individual duplicate entries, keeping the empty folder (%s)',
  async (available) => {
    storageAvailable = available;
    const page = { title: 'Docs', url: 'https://example.org/' };
    await saveCategory('Pages', [page, page]);

    const folder = await read();
    await expect(
      changeCategoryPage(folder, 1, { title: '', url: 'javascript:alert(1)' }),
    ).rejects.toThrow('Enter an HTTP or HTTPS URL');
    await changeCategoryPage(folder, 1, { title: '', url: 'https://example.com' });
    expect((await read()).tabs).toEqual([
      page,
      { title: 'example.com', url: 'https://example.com/' },
    ]);
    await expect(changeCategoryPage(folder, 1, null)).rejects.toThrow('The page list has changed');
    await changeCategoryPage(await read(), 0, null);
    await changeCategoryPage(await read(), 0, null);
    expect(await read()).toEqual({ ...folder, tabs: [] });
  },
);

it('saves and notifies without the extension storage API, preserving data when it returns', async () => {
  await saveCategory('既存', [{ title: 'Docs', url: 'https://example.org/' }]);
  storageAvailable = false;
  const refresh = vi.fn<() => void>();
  onSavedCategoriesChanged(refresh);
  await saveCategory('旅行', [{ title: 'Map', url: 'https://example.org/map' }]);
  await savePageLimit('all');
  expect(refresh).toHaveBeenCalledTimes(2);
  const fallback = await loadSavedCategories();
  expect(fallback.categories.map((category) => category.name)).toEqual(['旅行']);
  storageAvailable = true;
  expect((await loadSavedCategories()).categories).toHaveLength(2);
  expect(await loadSavedCategories()).toMatchObject({ pageLimit: 'all' });
  await savePageLimit(3);
  await removeCategory(fallback.categories[0].id);
  const final = await loadSavedCategories();
  expect(final.pageLimit).toBe(3);
  expect(final.categories.map((category) => category.name)).toEqual(['既存']);
});

it.each([true, false])(
  'renames only the stored name (extension storage: %s)',
  async (available) => {
    storageAvailable = available;
    await saveCategory('旅行', [{ title: '地図', url: 'https://example.org/map' }]);
    const [folder] = (await loadSavedCategories()).categories;
    await renameCategory(folder.id, ' 京都旅行 ');
    await expect(renameCategory(folder.id, '  ')).rejects.toThrow('Enter a folder name');
    expect((await loadSavedCategories()).categories).toEqual([{ ...folder, name: '京都旅行' }]);
    await removeCategory(folder.id);
    await expect(renameCategory(folder.id, '復元')).rejects.toThrow('Folder not found');
  },
);

it.each([true, false])(
  'appends manually entered sites without losing concurrent edits (%s)',
  async (available) => {
    storageAvailable = available;
    await saveCategory('資料', [{ title: 'Docs', url: 'https://example.org/' }]);
    const [folder] = (await loadSavedCategories()).categories;
    await Promise.all([
      addCategoryPage(folder.id, 'https://example.com', ''),
      renameCategory(folder.id, '更新'),
    ]);
    await addCategoryPage(folder.id, 'http://example.org/map', ' 地図 ');
    await expect(addCategoryPage(folder.id, 'javascript:alert(1)', '')).rejects.toThrow(
      'Enter an HTTP or HTTPS URL',
    );
    expect((await loadSavedCategories()).categories).toEqual([
      {
        ...folder,
        name: '更新',
        tabs: [
          ...folder.tabs,
          { title: 'example.com', url: 'https://example.com/' },
          { title: '地図', url: 'http://example.org/map' },
        ],
      },
    ]);
  },
);
