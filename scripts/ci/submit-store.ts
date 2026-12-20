import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  amoAuthorization,
  amoBase,
  amoId,
  check,
  chromeTarget,
  cwsBase,
  extensionId,
  required,
  StoreError,
} from './check-store-auth.ts';

// Do not follow redirects, print response bodies, or retry writes after ambiguous failures.
async function request<T>(url: string, authorization: string, body?: BodyInit): Promise<T> {
  const response = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      authorization,
      ...(typeof body === 'string' && { 'content-type': 'application/json' }),
    },
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(60_000),
  });
  check(
    response.ok,
    `Store returned HTTP ${response.status}. Check its dashboard before retrying.`,
  );
  return response.json();
}

async function poll<T>(
  read: () => Promise<T>,
  done: (value: T) => boolean,
  remaining = 48,
): Promise<T> {
  const value = await read();
  if (done(value)) return value;
  check(remaining > 1, 'Validation timed out. Check the store before retrying.');
  await delay(5000);
  return poll(read, done, remaining - 1);
}

type ChromeStatus = {
  itemId: string;
  takenDown?: boolean;
  warned?: boolean;
  lastAsyncUploadState?: string;
  submittedItemRevisionStatus?: { state: string };
  publishedItemRevisionStatus?: { distributionChannels: { crxVersion: string }[] };
};

function checkChromeListing(before: ChromeStatus, version: string) {
  const channels = before.publishedItemRevisionStatus?.distributionChannels;
  check(
    before.itemId === extensionId && !before.takenDown && !before.warned,
    'Check the existing Chrome listing for policy warnings or removal.',
  );
  check(
    before.lastAsyncUploadState !== 'IN_PROGRESS' &&
      (!before.submittedItemRevisionStatus ||
        ['REJECTED', 'CANCELLED'].includes(before.submittedItemRevisionStatus.state)),
    'Chrome already has an active submission or upload.',
  );
  check(
    channels?.length &&
      channels.every(
        ({ crxVersion }) =>
          /^\d+(\.\d+){0,3}$/.test(crxVersion) &&
          version.localeCompare(crxVersion, 'en', { numeric: true }) > 0,
      ),
    'Check the currently published Chrome version.',
  );
}

async function chrome(version: string, zip: File) {
  const { auth, path } = chromeTarget();
  const status = () => request<ChromeStatus>(`${cwsBase}${path}:fetchStatus`, auth);
  checkChromeListing(await status(), version);
  const upload = await request<{ itemId: string; uploadState: string; crxVersion?: string }>(
    `${cwsBase}/upload${path}:upload`,
    auth,
    zip,
  );
  check(upload.itemId === extensionId, 'Unexpected Chrome upload target.');
  if (upload.uploadState === 'IN_PROGRESS') {
    const result = await poll(status, (value) => value.lastAsyncUploadState !== 'IN_PROGRESS');
    check(
      result.itemId === extensionId && result.lastAsyncUploadState === 'SUCCEEDED',
      'Chrome asynchronous upload failed.',
    );
    // fetchStatus does not identify the draft version for an asynchronous upload.
    throw new StoreError('Check and submit the asynchronous draft manually in Chrome.');
  }
  check(
    upload.uploadState === 'SUCCEEDED' && upload.crxVersion === version,
    'Chrome upload failed or returned a different version.',
  );
  checkChromeListing(await status(), version);
  const review = await request<{ itemId: string; state: string }>(
    `${cwsBase}${path}:publish`,
    auth,
    JSON.stringify({ publishType: 'STAGED_PUBLISH', blockOnWarnings: true }),
  );
  check(
    review.itemId === extensionId && ['PENDING_REVIEW', 'STAGED'].includes(review.state),
    'Check the Chrome submission status before retrying.',
  );
}

type Validation = {
  uuid: string;
  channel: string;
  processed: unknown;
  submitted: unknown;
  valid: unknown;
  version: string;
};

async function firefox(version: string, zip: File, source: File) {
  const form = new FormData();
  form.set('channel', 'listed');
  form.set('upload', zip);
  const { uuid } = await request<{ uuid: string }>(`${amoBase}upload/`, amoAuthorization(), form);
  check(/^[0-9a-f-]{32,36}$/i.test(uuid), 'Unexpected Firefox upload ID.');
  const details = await poll(
    () =>
      request<Validation>(
        `${amoBase}upload/${uuid}/?full_check=true&addon=${amoId}`,
        amoAuthorization(),
      ),
    (value) => value.processed === true,
  );
  check(
    details.uuid === uuid &&
      details.channel === 'listed' &&
      details.submitted === false &&
      details.valid === true &&
      details.version === version,
    'Firefox validation failed. Check for duplicate or incompatible versions.',
  );
  const submit = new FormData();
  submit.set('upload', uuid);
  submit.set('source', source);
  submit.set(
    'approval_notes',
    'See docs/RELEASE.md in the attached sources for build instructions.',
  );
  const created = await request<{ version: string; channel: string; source: string }>(
    `${amoBase}addon/${amoId}/versions/`,
    amoAuthorization(),
    submit,
  );
  check(
    created.version === version && created.channel === 'listed' && created.source,
    'Confirm the version and reviewer sources in AMO before retrying.',
  );
}

export async function submitStore(store: string) {
  const tag = required('RELEASE_TAG');
  check(/^v\d+\.\d+\.\d+$/.test(tag), 'Expected a release tag vX.Y.Z.');
  const version = tag.slice(1);
  const archive = async (kind: string) => {
    const name = `new-tab-lineup-${version}-${kind}.zip`;
    const bytes = await readFile(join(required('RUNNER_TEMP'), 'store-release', name));
    return new File([new Uint8Array(bytes)], name, { type: 'application/zip' });
  };
  if (store === 'chrome') await chrome(version, await archive('chrome'));
  else if (store === 'firefox')
    await firefox(version, await archive('firefox'), await archive('sources'));
  else throw new StoreError('Specify chrome or firefox.');
  console.log(`Submitted ${store} ${tag}. Check the store dashboard for review status.`);
}

if (import.meta.main) {
  try {
    await submitStore(process.argv[2]);
  } catch (error) {
    console.error(
      error instanceof StoreError
        ? error.message
        : 'Store submission interrupted. Check the store dashboard before retrying.',
    );
    process.exitCode = 1;
  }
}
