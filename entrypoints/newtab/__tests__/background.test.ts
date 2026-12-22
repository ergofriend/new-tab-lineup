import { setImmediate } from 'node:timers/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import background from '../../background/index';
import * as omnibox from '../../background/omnibox';
import { fakeBrowser } from './fake-browser';

beforeEach(() => {
  fakeBrowser.reset();
});
afterEach(() => {
  vi.restoreAllMocks();
});

function setup() {
  const api = fakeBrowser.omnibox;
  vi.spyOn(api, 'setDefaultSuggestion').mockImplementation(() => {});
  const changed = vi.spyOn(api.onInputChanged, 'addListener').mockImplementation(() => {});
  const entered = vi.spyOn(api.onInputEntered, 'addListener').mockImplementation(() => {});
  const cancelled = vi.spyOn(api.onInputCancelled, 'addListener').mockImplementation(() => {});
  const search = vi.spyOn(omnibox, 'searchOmniboxEntries');
  const open = vi.spyOn(omnibox, 'openOmniboxTarget').mockResolvedValue(true);
  background.main();
  return {
    change: changed.mock.calls[0][0],
    enter: entered.mock.calls[0][0],
    cancel: cancelled.mock.calls[0][0],
    search,
    open,
  };
}

const match = { kind: 'tab', tabId: 3, url: 'https://example.org/', title: 'Docs' } as const;

it.each(['enter', 'cancel'] as const)('ignores pending suggestions after %s', async (action) => {
  const { change, enter, cancel, search, open } = setup();
  const pending = Promise.withResolvers<[typeof match]>();
  search.mockReturnValueOnce(pending.promise);
  const suggest = vi.fn<() => void>();
  change('Doc', suggest);
  if (action === 'enter') enter('Doc', 'currentTab');
  else cancel();
  pending.resolve([match]);
  await setImmediate();
  expect(suggest).not.toHaveBeenCalled();
  enter(match.url, 'currentTab');
  expect(open).toHaveBeenLastCalledWith(match.url, 'currentTab', []);
});

it('uses only the newest suggestions and consumes them once', async () => {
  const { change, enter, search, open } = setup();
  const pending = Promise.withResolvers<[]>();
  search.mockReturnValueOnce(pending.promise).mockResolvedValueOnce([match]);
  const older = vi.fn<() => void>();
  const newer = vi.fn<() => void>();
  change('D', older);
  change('Doc', newer);
  await vi.waitFor(() => expect(newer).toHaveBeenCalledOnce());
  pending.resolve([]);
  await setImmediate();
  expect(older).not.toHaveBeenCalled();
  enter(match.url, 'currentTab');
  expect(open).toHaveBeenCalledWith(match.url, 'currentTab', [match]);
  enter(match.url, 'currentTab');
  expect(open).toHaveBeenLastCalledWith(match.url, 'currentTab', []);
});

it('discards suggestions if the browser has already closed the input session', async () => {
  const { change, enter, search, open } = setup();
  search.mockResolvedValueOnce([match]);
  const suggest = vi.fn<() => void>(() => {
    throw new Error('Input session ended');
  });
  change('Doc', suggest);
  await setImmediate();
  expect(suggest).toHaveBeenCalledOnce();
  enter(match.url, 'currentTab');
  expect(open).toHaveBeenCalledWith(match.url, 'currentTab', []);
});

it('clears the last suggestions after a search fails', async () => {
  const { change, enter, search, open } = setup();
  search.mockResolvedValueOnce([match]).mockRejectedValueOnce(new Error('Search failed'));
  const suggest = vi.fn<() => void>();
  change('Doc', suggest);
  await setImmediate();
  change('Docs', suggest);
  await setImmediate();
  expect(suggest).toHaveBeenLastCalledWith([]);
  enter(match.url, 'currentTab');
  expect(open).toHaveBeenCalledWith(match.url, 'currentTab', []);
});
