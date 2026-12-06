import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  onSavedCategoriesChanged,
  loadSavedCategories,
  saveCategory,
  removeCategory,
  renameCategory,
  addCategoryPage,
  changeCategoryPage,
  saveListMode,
  saveContentsMode,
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
it('defaults to five categories with independently expandable contents', async () => {
  expect(await loadSavedCategories()).toEqual({
    all: false,
    contents: 'individual',
    categories: [],
  });
});
it('keeps concurrent saves separate and retains preference changes when deleting', async () => {
  const tabs = [{ title: 'Docs', url: 'https://example.org/' }];
  await Promise.all([
    saveCategory(' A ', tabs),
    saveCategory('B', tabs),
    saveListMode(true),
    saveContentsMode('single'),
  ]);
  const state = await loadSavedCategories();
  expect(state.categories.map((category) => category.name).toSorted()).toEqual(['A', 'B']);
  await removeCategory(state.categories[0].id);
  expect(await loadSavedCategories()).toEqual({
    all: true,
    contents: 'single',
    categories: [state.categories[1]],
  });
});
it('rejects empty categories', async () => {
  await expect(saveCategory('Empty', [])).rejects.toThrow(
    'A folder name and at least one tab are required',
  );
  expect((await loadSavedCategories()).categories).toEqual([]);
});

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
  await saveListMode(true);
  await saveContentsMode('single');
  expect(refresh).toHaveBeenCalledTimes(3);
  const fallback = await loadSavedCategories();
  expect(fallback.categories.map((category) => category.name)).toEqual(['旅行']);
  storageAvailable = true;
  expect((await loadSavedCategories()).categories).toHaveLength(2);
  expect(await loadSavedCategories()).toMatchObject({ all: true, contents: 'single' });
  await saveListMode(false);
  await removeCategory(fallback.categories[0].id);
  const final = await loadSavedCategories();
  expect(final.all).toBe(false);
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
