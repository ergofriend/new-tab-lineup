import { afterEach, expect, it, vi } from 'vitest';
import { createRequestGuard, debounce, lazy, onNextFrame } from '@/shared/scheduling';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('invalidates only earlier reads from the same source', () => {
  const history = createRequestGuard();
  const bookmarks = createRequestGuard().begin();
  const earlier = history.begin();
  const latest = history.begin();
  expect(earlier()).toBe(false);
  expect(latest()).toBe(true);
  history.invalidate();
  expect(latest()).toBe(false);
  expect(bookmarks()).toBe(true);
});

it('waits for the last event and supports cancellation and reuse', () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  const callback = vi.fn<() => void>();
  const update = debounce(callback, 60);
  update.schedule();
  vi.advanceTimersByTime(40);
  update.schedule();
  vi.advanceTimersByTime(59);
  expect(callback).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(callback).toHaveBeenCalledOnce();
  update.schedule();
  update.cancel();
  vi.runAllTimers();
  expect(callback).toHaveBeenCalledOnce();
  update.schedule();
  vi.runAllTimers();
  expect(callback).toHaveBeenCalledTimes(2);
});

it('coalesces layout updates until the next frame', () => {
  const frame = vi.fn<typeof requestAnimationFrame>();
  vi.stubGlobal('requestAnimationFrame', frame);
  const redraw = vi.fn<() => void>();
  const schedule = onNextFrame(redraw);
  schedule();
  schedule();
  expect(frame).toHaveBeenCalledOnce();
  expect(redraw).not.toHaveBeenCalled();
  frame.mock.calls[0][0](0);
  expect(redraw).toHaveBeenCalledOnce();
  schedule();
  expect(frame).toHaveBeenCalledTimes(2);
});

it('shares the pending load with concurrent callers', async () => {
  const initialize = vi.fn<() => Promise<string>>().mockResolvedValue('loaded');
  const load = lazy(initialize);
  expect(initialize).not.toHaveBeenCalled();
  const pending = load();
  expect(load()).toBe(pending);
  await expect(pending).resolves.toBe('loaded');
  expect(load()).toBe(pending);
  expect(initialize).toHaveBeenCalledOnce();
});

it.each([null, undefined])('caches an unavailable resource (%s)', (value) => {
  const initialize = vi.fn<() => typeof value>().mockReturnValue(value);
  const get = lazy(initialize);
  expect(get()).toBe(value);
  expect(get()).toBe(value);
  expect(initialize).toHaveBeenCalledOnce();
});
