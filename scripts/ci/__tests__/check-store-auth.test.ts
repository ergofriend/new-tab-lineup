import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkStoreAuth } from '../check-store-auth';

const browserId = 'plejaonffgfmdllgpiheakgplnbipcbn';
const api = 'https://addons.mozilla.org/api/v5/addons/addon/';
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('CWS_PUBLISHER_ID', 'my-publisher');
  vi.stubEnv('CWS_TOKEN', 'test-token');
  vi.stubEnv('AMO_ISSUER', 'test-issuer');
  vi.stubEnv('AMO_SECRET', 'test-secret');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe('read-only store authentication', () => {
  it('only fetches the configured Chrome item status', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ itemId: browserId }));
    await checkStoreAuth('chrome');
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      `https://chromewebstore.googleapis.com/v2/publishers/my-publisher/items/${browserId}:fetchStatus`,
      expect.objectContaining({
        method: 'GET',
        redirect: 'error',
        headers: { authorization: 'Bearer test-token' },
      }),
    );
  });

  it('requires the expected item even on success', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ itemId: 'other' }));
    await expect(checkStoreAuth('chrome')).rejects.toThrow(/item/);
  });

  it('finds the AMO add-on on the authenticated author list without following untrusted URLs', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ results: [{ id: 77 }], next: 'https://invalid.example/' }),
    );
    fetchMock.mockResolvedValueOnce(Response.json({ results: [{ id: 3155734 }], next: null }));
    await checkStoreAuth('firefox');
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([`${api}?page=1`, `${api}?page=2`]);
    const tokens = fetchMock.mock.calls.map(([, init]) => {
      expect(init).toMatchObject({ method: 'GET', redirect: 'error' });
      const jwt = new Headers(init?.headers).get('authorization');
      expect(jwt).toMatch(/^JWT /);
      return jwt;
    });
    expect(tokens[0]).not.toEqual(tokens[1]);
  });

  it.each([{ id: 3155734 }, { results: [{ id: 77 }], next: null }])(
    'rejects a public detail or unrelated list',
    async (body) => {
      fetchMock.mockResolvedValueOnce(Response.json(body));
      await expect(checkStoreAuth('firefox')).rejects.toThrow(/AMO author list/);
    },
  );

  it.each([302, 401, 403, 500])('redacts the response on HTTP %s', async (status) => {
    fetchMock.mockResolvedValueOnce(new Response('private data', { status }));
    await expect(checkStoreAuth('firefox')).rejects.toThrow(`Store returned HTTP ${status}.`);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not surface raw fetch errors', async () => {
    fetchMock.mockRejectedValueOnce(new Error('private data'));
    await expect(checkStoreAuth('chrome')).rejects.toThrow(
      /^Store authentication request failed\.$/,
    );
  });

  it.each([
    ['chrome', 'CWS_TOKEN'],
    ['chrome', 'CWS_PUBLISHER_ID'],
    ['firefox', 'AMO_ISSUER'],
    ['firefox', 'AMO_SECRET'],
    ['both', ''],
  ])('rejects bad credentials or target (%s %s) before contacting a store', async (store, key) => {
    if (key) vi.stubEnv(key, '');
    await expect(checkStoreAuth(store)).rejects.toThrow(/configuration|Specify chrome or firefox/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
