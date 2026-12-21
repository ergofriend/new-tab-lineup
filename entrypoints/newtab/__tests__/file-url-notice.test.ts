import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountNotifications } from '../notifications';
import { bindToaster } from '../toaster';

vi.mock('../notifications', () => ({ mountNotifications: vi.fn<typeof mountNotifications>() }));

const ready = () => vi.waitFor(() => expect(mountNotifications).toHaveBeenCalledTimes(1));

function setup() {
  const show = vi.fn<ReturnType<typeof mountNotifications>['show']>();
  const dismiss = vi.fn<(id: number) => void>();
  const view = { show, dismiss, redraw: vi.fn<() => void>(), cancelSwipe: vi.fn<() => boolean>() };
  vi.mocked(mountNotifications).mockReturnValue(view);
  vi.stubGlobal('document', { createElement: () => ({ textContent: 'previous' }) });
  const root = document.createElement('div');
  const status = document.createElement('p');
  const notices = bindToaster(root, status);
  return { notices, show, dismiss, status };
}

describe('notification lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads only on demand and drops pending notices dismissed before the import resolves', async () => {
    const { notices, show } = setup();
    notices.redraw();
    notices.showFileUrls([]);
    expect(notices.dismissFirst()).toBe(false);
    expect(mountNotifications).not.toHaveBeenCalled();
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
    const forget = vi.mocked(mountNotifications).mock.calls[0][1];
    forget(id);
    expect(content()).toBeNull();
    notices.redraw();
    expect(show).toHaveBeenCalledTimes(1);
    expect(notices.dismissFirst()).toBe(false);
  });

  it('does not dismiss status messages when a file succeeds', async () => {
    const { notices, show, dismiss, status } = setup();
    notices.showFileUrls(['file:///local']);
    notices.showStatus('完了', 'Done');
    notices.showStatus('失敗', 'Error', 'error');
    await ready();
    expect(status.textContent).toBe('');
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
