import { signal } from '@preact/signals';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createBulkOpen, directLinks } from '../features/bookmarks/bulk-open';
import type { Notices } from '../ui/actions';
import { fakeBrowser, tabDefaults } from './fake-browser';

beforeEach(() => {
  fakeBrowser.reset();
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', { activeElement: null });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each(['unchanged', 'removed', 'stop'] as const)(
  'waits for validation between batches and stays cancelable (%s)',
  async (outcome) => {
    const create = vi.spyOn(fakeBrowser.tabs, 'create').mockResolvedValue(tabDefaults);
    const ready = signal(true);
    const bulk = createBulkOpen(
      {
        showStatus: vi.fn<Notices['showStatus']>(),
        showFileUrls: vi.fn<Notices['showFileUrls']>(),
        dismissFileUrls: vi.fn<Notices['dismissFileUrls']>(),
      },
      ready,
    );
    const folder = {
      id: 'docs',
      title: 'Folder',
      syncing: false,
      children: Array.from({ length: 6 }, (_, i) => ({
        id: String(i),
        title: String(i),
        syncing: false,
        url: 'https://example.org/' + i,
      })),
    };
    const opening = bulk.open([folder], () => folder.title, directLinks(folder));
    expect(create).toHaveBeenCalledTimes(5);
    ready.value = false;
    await vi.advanceTimersByTimeAsync(200);
    expect(create).toHaveBeenCalledTimes(5);
    expect(bulk.busy.value).toBe(true);

    if (outcome === 'stop') {
      bulk.stop();
    } else {
      if (outcome === 'removed') folder.children.pop();
      bulk.revalidate([{ folder, source: 'Toolbar' }]);
      ready.value = true;
    }
    await opening;
    expect(create).toHaveBeenCalledTimes(outcome === 'unchanged' ? 6 : 5);
    expect(bulk.busy.value).toBe(false);
  },
);
