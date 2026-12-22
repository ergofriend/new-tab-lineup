import { signal } from '@preact/signals';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createBulkOpen, directLinks } from '../features/bookmarks/bulk-open';
import type { Notices } from '../ui/actions';
import { bookmark, fakeBrowser, folder, tabDefaults } from './fake-browser';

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
    const links = Array.from({ length: 6 }, (_, i) =>
      bookmark(String(i), String(i), 'https://example.org/' + i),
    );
    const docs = folder('docs', links, 'Folder');
    const opening = bulk.open([docs], () => docs.title, directLinks(docs));
    expect(create).toHaveBeenCalledTimes(5);
    ready.value = false;
    await vi.advanceTimersByTimeAsync(200);
    expect(create).toHaveBeenCalledTimes(5);
    expect(bulk.busy.value).toBe(true);

    if (outcome === 'stop') {
      bulk.stop();
    } else {
      if (outcome === 'removed') docs.children.pop();
      bulk.revalidate([{ folder: docs, source: 'Toolbar' }]);
      ready.value = true;
    }
    await opening;
    expect(create).toHaveBeenCalledTimes(outcome === 'unchanged' ? 6 : 5);
    expect(bulk.busy.value).toBe(false);
  },
);
