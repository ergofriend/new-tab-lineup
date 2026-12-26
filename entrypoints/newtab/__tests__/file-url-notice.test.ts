import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNotifications } from '../features/notifications/notifications';
import { createToaster } from '../features/notifications/toaster';
import { setLanguage } from '../ui/language';

vi.mock('../features/notifications/notifications', () => ({
  createNotifications: vi.fn<typeof createNotifications>(),
}));

async function ready() {
  await vi.dynamicImportSettled();
  expect(createNotifications).toHaveBeenCalledOnce();
}

function setup() {
  const show = vi.fn<ReturnType<typeof createNotifications>['show']>();
  const dismiss = vi.fn<(id: number) => void>();
  const view = {
    events: {},
    show,
    dismiss,
    View: vi.fn<ReturnType<typeof createNotifications>['View']>(),
    cancelSwipe: vi.fn<() => boolean>(),
  };
  vi.mocked(createNotifications).mockReturnValue(view);
  const notices = createToaster();
  const { status } = notices;
  status.value = 'previous';
  return { notices, show, dismiss, status };
}

describe('notification lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    setLanguage('ja');
  });

  it('translates a visible status and refreshes the same notice in the new language', async () => {
    const { notices, show } = setup();
    notices.showStatus((text) => text.bulk.opened(1));
    await ready();
    const [id, content] = show.mock.calls[0];
    expect(content()).toMatchObject({ props: { children: '1件のタブを開きました' } });

    setLanguage('en');
    notices.redraw();
    expect(content()).toMatchObject({ props: { children: 'Opened 1 tab' } });
    notices.showStatus((text) => text.bulk.opened(1));
    expect(show.mock.calls.map(([key]) => key)).toEqual([id, id, id]);

    notices.showStatus((text) => text.bulk.opened(2));
    expect(show.mock.calls.at(-1)?.[0]).not.toBe(id);
  });

  it('loads only on demand and drops pending notices dismissed before the import resolves', async () => {
    const { notices, show } = setup();
    notices.redraw();
    notices.showFileUrls([]);
    expect(notices.dismissFirst()).toBe(false);
    expect(createNotifications).not.toHaveBeenCalled();
    notices.showFileUrls(['file:///a']);
    notices.dismissFileUrls();
    await ready();
    expect(show).not.toHaveBeenCalled();
  });

  it('keeps only the three most recent distinct notices while loading', async () => {
    const { notices, show, dismiss } = setup();
    for (const name of ['a', 'b', 'a', 'c', 'd']) notices.showFileUrls(['file:///' + name]);
    await ready();
    expect(show.mock.calls.map(([id]) => id)).toEqual([3, 4, 5]);
    expect(notices.dismissFirst()).toBe(true);
    expect(dismiss).toHaveBeenCalledWith(5);
    notices.dismissFileUrls();
    expect(notices.dismissFirst()).toBe(false);
  });

  it('refreshes a repeated notice without growing the stack', async () => {
    const { notices, show, dismiss } = setup();
    notices.showFileUrls(['file:///a', 'file:///b']);
    await ready();
    notices.showFileUrls(['file:///a', 'file:///b']);
    expect(show.mock.calls.map(([id]) => id)).toEqual([1, 1]);
    expect(dismiss).not.toHaveBeenCalled();
  });

  it('does not expose a dismissed file path to history callbacks', async () => {
    const { notices, show } = setup();
    notices.showFileUrls(['file:///local']);
    await ready();
    const [id, content, error, duration] = show.mock.calls[0];
    expect([error, duration]).toEqual([false, 6000]);
    expect(content()).not.toBeNull();
    const forget = vi.mocked(createNotifications).mock.calls[0][1];
    forget(id);
    expect(content()).toBeNull();
    notices.redraw();
    expect(show).toHaveBeenCalledTimes(1);
    expect(notices.dismissFirst()).toBe(false);
  });

  it('does not dismiss status messages when a file succeeds', async () => {
    const { notices, show, dismiss, status } = setup();
    notices.showFileUrls(['file:///local']);
    notices.showStatus((text) => text.legacy.deleted);
    notices.showStatus((text) => text.legacy.deleteError, 'error');
    await ready();
    expect(status.value).toBe('');
    expect(show.mock.calls.map(([, , error, duration]) => [error, duration])).toEqual([
      [false, 6000],
      [false, 4000],
      [true, 6000],
    ]);
    notices.dismissFileUrls();
    expect(dismiss.mock.calls).toEqual([[1]]);
    expect(notices.dismissFirst()).toBe(true);
    expect(dismiss).toHaveBeenLastCalledWith(3);
  });
});
