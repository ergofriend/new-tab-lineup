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
const authorList = { results: [{ id: 3155734 }], next: null };
const authorUrl = `${amo}addon/?page=1`;
const versionUrl = `${amo}addon/3155734/versions/v0.2.1/`;
const uuid = '12345678-1234-1234-1234-123456789abc';
const version = '0.2.1';
function revision(state: string, ...versions: string[]) {
  return { state, distributionChannels: versions.map((crxVersion) => ({ crxVersion })) };
}
const published = {
  itemId,
  publishedItemRevisionStatus: revision('PUBLISHED', '0.1.10'),
};
const current = { itemId, publishedItemRevisionStatus: revision('PUBLISHED', version) };
const listed = { version, channel: 'listed', is_disabled: false, file: { status: 'public' } };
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

function absentOnAMO() {
  respond(authorList);
  fetchMock.mockResolvedValueOnce(Response.json({ detail: 'Not found.' }, { status: 404 }));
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
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  await rm(temp, { recursive: true, force: true });
});

describe('Chrome submission', () => {
  it.each([
    current,
    { ...published, submittedItemRevisionStatus: revision('PENDING_REVIEW', version) },
    { ...published, submittedItemRevisionStatus: revision('STAGED', version) },
  ])('skips the same published or submitted version without writing', async (listing) => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    respond(listing);
    await submitStore('chrome');
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      `${google}${cws}:fetchStatus`,
      expect.objectContaining({ method: 'GET' }),
    );
    expect(log).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/^Skipped chrome v0\.2\.1\b/),
    );
  });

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
    { ...current, itemId: 'other' },
    { ...current, warned: true },
    { ...current, takenDown: true },
    { ...current, lastAsyncUploadState: 'IN_PROGRESS' },
    { submittedItemRevisionStatus: { state: 'STAGED' } },
    { ...current, submittedItemRevisionStatus: revision('PENDING_REVIEW', '0.2.2') },
    { submittedItemRevisionStatus: revision('UNKNOWN', version) },
    { publishedItemRevisionStatus: revision('PUBLISHED', '0.10.0') },
    { publishedItemRevisionStatus: revision('PUBLISHED', version, '0.10.0') },
    { publishedItemRevisionStatus: revision('PUBLISHED', version, 'invalid') },
    { publishedItemRevisionStatus: revision('PUBLISHED_TO_TESTERS', version) },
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
      { ...published, submittedItemRevisionStatus: revision('STAGED', version) },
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
  it.each(['public', 'unreviewed'])(
    'skips an existing %s version before upload',
    async (status) => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      respond(authorList, { ...listed, file: { status } });
      await submitStore('firefox');
      expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
        [authorUrl, 'GET'],
        [versionUrl, 'GET'],
      ]);
      expect(log).toHaveBeenCalledExactlyOnceWith(
        expect.stringMatching(/^Skipped firefox v0\.2\.1\b/),
      );
    },
  );

  it.each([
    { ...listed, is_disabled: true },
    { ...listed, is_disabled: undefined },
    { ...listed, file: { status: 'disabled' } },
    { ...listed, file: { status: 'unknown' } },
    { ...listed, channel: 'unlisted' },
    { ...listed, version: '0.2.0' },
    { ...listed, file: null },
    null,
  ])('stops on disabled, mismatched or unverified version data', async (detail) => {
    respond(authorList);
    fetchMock.mockResolvedValueOnce(Response.json(detail));
    await expect(submitStore('firefox')).rejects.toThrow(/Firefox version/);
    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'GET']);
  });

  it.each([401, 403, 429, 500])('stops on version lookup HTTP %i', async (status) => {
    respond(authorList);
    fetchMock.mockResolvedValueOnce(new Response('private data', { status }));
    await expect(submitStore('firefox')).rejects.toThrow(`HTTP ${status}.`);
    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'GET']);
  });

  it('does not treat an unknown author listing as a missing version', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(submitStore('firefox')).rejects.toThrow(/HTTP 404/);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      authorUrl,
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('checks the existing listing and sends the matching source with a new JWT per request', async () => {
    absentOnAMO();
    respond({ uuid }, validated, {
      version,
      channel: 'listed',
      source: 'https://example.org/source.zip',
    });
    await submitStore('firefox');
    const calls = fetchMock.mock.calls;
    expect(calls.map(([url]) => url)).toEqual([
      authorUrl,
      versionUrl,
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
    expect(tokens.size).toBe(5);
    const first = calls[2][1]?.body;
    const last = calls[4][1]?.body;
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
      absentOnAMO();
      respond({ uuid }, { ...validated, ...data });
      await expect(submitStore('firefox')).rejects.toThrow(/validation failed/);
      expect(fetchMock).toHaveBeenCalledTimes(4);
    },
  );

  it('never retries failed writes or echoes the store response', async () => {
    absentOnAMO();
    fetchMock.mockResolvedValueOnce(new Response('secret', { status: 500 }));
    await expect(submitStore('firefox')).rejects.toThrow(
      /^Store returned HTTP 500\. Check its dashboard before retrying\.$/,
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

it('rejects an unknown store before reading the release archives', async () => {
  vi.stubEnv('RUNNER_TEMP', '');
  await expect(submitStore('other')).rejects.toThrow('Specify chrome or firefox.');
  expect(fetchMock).not.toHaveBeenCalled();
});

it('rejects invalid tags and missing credentials before contacting the store', async () => {
  vi.stubEnv('AMO_SECRET', '');
  await expect(submitStore('firefox')).rejects.toThrow(/AMO_SECRET/);
  vi.stubEnv('RELEASE_TAG', 'v0.2.1/../payload');
  await expect(submitStore('chrome')).rejects.toThrow(/release tag/);
  expect(fetchMock).not.toHaveBeenCalled();
});
