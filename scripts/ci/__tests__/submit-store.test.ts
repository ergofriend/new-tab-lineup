import { createHmac } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { submitStore } from '../submit-store';

const itemId = 'plejaonffgfmdllgpiheakgplnbipcbn';
const cws = `/v2/publishers/my-publisher/items/${itemId}`;
const google = 'https://chromewebstore.googleapis.com';
const amo = 'https://addons.mozilla.org/api/v5/addons/';
const uuid = '12345678-1234-1234-1234-123456789abc';
const version = '0.2.1';
const published = {
  itemId,
  publishedItemRevisionStatus: { distributionChannels: [{ crxVersion: '0.1.10' }] },
};
const validated = {
  uuid,
  version,
  processed: true,
  valid: true,
  submitted: false,
  channel: 'listed',
};
const fetchMock = vi.fn<typeof fetch>();
let temp: string;
function respond(...responses: object[]) {
  for (const response of responses) fetchMock.mockResolvedValueOnce(Response.json(response));
}

beforeEach(async () => {
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('RELEASE_TAG', `v${version}`);
  vi.stubEnv('CWS_PUBLISHER_ID', 'my-publisher');
  vi.stubEnv('CWS_TOKEN', 'chrome-token');
  vi.stubEnv('AMO_ISSUER', 'test-issuer');
  vi.stubEnv('AMO_SECRET', 'test-key');
  temp = await mkdtemp(join(tmpdir(), 'submit-test-'));
  vi.stubEnv('RUNNER_TEMP', temp);
  const dir = join(temp, 'store-release');
  await mkdir(dir);
  await Promise.all(
    ['chrome', 'firefox', 'sources'].map((kind) =>
      writeFile(join(dir, `new-tab-lineup-${version}-${kind}.zip`), kind),
    ),
  );
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  await rm(temp, { recursive: true, force: true });
});

describe('Chrome submission', () => {
  it('requests staged review only after rechecking the listing', async () => {
    respond(published, { itemId, uploadState: 'SUCCEEDED', crxVersion: version }, published);
    respond({ itemId, state: 'PENDING_REVIEW' });
    await submitStore('chrome');
    const calls = fetchMock.mock.calls;
    expect(calls[0][0]).toBe(`${google}${cws}:fetchStatus`);
    expect(calls[1][0]).toBe(`${google}/upload${cws}:upload`);
    const file = calls[1][1]?.body;
    expect(file instanceof File && (await file.text())).toBe('chrome');
    expect(calls.at(-1)).toEqual([
      `${google}${cws}:publish`,
      expect.objectContaining({
        body: JSON.stringify({ publishType: 'STAGED_PUBLISH', blockOnWarnings: true }),
        method: 'POST',
      }),
    ]);
    for (const [, init] of calls) {
      expect(init?.redirect).toBe('error');
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer chrome-token');
    }
  });

  it.each([
    { warned: true },
    { takenDown: true },
    { submittedItemRevisionStatus: { state: 'STAGED' } },
    { lastAsyncUploadState: 'IN_PROGRESS' },
    { publishedItemRevisionStatus: { distributionChannels: [{ crxVersion: version }] } },
    { publishedItemRevisionStatus: { distributionChannels: [{ crxVersion: '0.10.0' }] } },
  ])('rejects an active or obsolete upload', async (state) => {
    respond({ ...published, ...state });
    await expect(submitStore('chrome')).rejects.toThrow(/Chrome/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never publishes an asynchronous draft whose version cannot be verified', async () => {
    respond(
      published,
      { itemId, uploadState: 'IN_PROGRESS' },
      { itemId, lastAsyncUploadState: 'SUCCEEDED' },
    );
    await expect(submitStore('chrome')).rejects.toThrow(/manually/);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('stops if an approved draft appears between upload and review', async () => {
    respond(
      published,
      { itemId, uploadState: 'SUCCEEDED', crxVersion: version },
      { ...published, submittedItemRevisionStatus: { state: 'STAGED' } },
    );
    await expect(submitStore('chrome')).rejects.toThrow(/active submission/);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('stops before review when Chrome reports another version', async () => {
    respond(published, { itemId, uploadState: 'SUCCEEDED', crxVersion: '1.0.0' });
    await expect(submitStore('chrome')).rejects.toThrow(/different version/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('AMO submission', () => {
  it('checks the existing listing and sends the matching source with a new JWT per request', async () => {
    respond({ uuid }, validated, {
      version,
      channel: 'listed',
      source: 'https://example.org/source.zip',
    });
    await submitStore('firefox');
    const calls = fetchMock.mock.calls;
    expect(calls.map(([url]) => url)).toEqual([
      `${amo}upload/`,
      `${amo}upload/${uuid}/?full_check=true&addon=3155734`,
      `${amo}addon/3155734/versions/`,
    ]);
    const tokens = new Set();
    for (const [, init] of calls) {
      const auth = new Headers(init?.headers).get('authorization') ?? '';
      expect(auth).toMatch(/^JWT /);
      const [header, body, signature] = auth.slice(4).split('.');
      expect(signature).toBe(
        createHmac('sha256', 'test-key').update(`${header}.${body}`).digest('base64url'),
      );
      const claims = JSON.parse(Buffer.from(body, 'base64url').toString());
      expect(claims.iss).toBe('test-issuer');
      expect(claims.exp - claims.iat).toBe(120);
      tokens.add(claims.jti);
      expect(init?.redirect).toBe('error');
    }
    expect(tokens.size).toBe(3);
    const first = calls[0][1]?.body;
    const last = calls[2][1]?.body;
    if (!(first instanceof FormData && last instanceof FormData))
      throw new Error('Expected multipart');
    const upload = first.get('upload');
    const sources = last.get('source');
    expect(first.get('channel')).toBe('listed');
    expect(upload instanceof File && (await upload.text())).toBe('firefox');
    expect(last.get('upload')).toBe(uuid);
    expect(sources instanceof File && (await sources.text())).toBe('sources');
  });

  it.each([{ valid: false }, { submitted: true }, { version: '0.2.0' }, { channel: 'unlisted' }])(
    'stops on a failed validation or mismatched upload',
    async (data) => {
      respond({ uuid }, { ...validated, ...data });
      await expect(submitStore('firefox')).rejects.toThrow(/validation failed/);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
  );

  it('never retries failed writes or echoes the store response', async () => {
    fetchMock.mockResolvedValueOnce(new Response('secret', { status: 500 }));
    await expect(submitStore('firefox')).rejects.toThrow(
      /^Store returned HTTP 500\. Check its dashboard before retrying\.$/,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

it('rejects invalid tags and missing credentials before contacting the store', async () => {
  vi.stubEnv('AMO_SECRET', '');
  await expect(submitStore('firefox')).rejects.toThrow(/AMO_SECRET/);
  vi.stubEnv('RELEASE_TAG', 'v0.2.1/../payload');
  await expect(submitStore('chrome')).rejects.toThrow(/release tag/);
  expect(fetchMock).not.toHaveBeenCalled();
});
