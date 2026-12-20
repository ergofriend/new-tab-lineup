import { createHmac, randomUUID } from 'node:crypto';

export const extensionId = 'plejaonffgfmdllgpiheakgplnbipcbn';
export const amoId = '3155734';
export const amoBase = 'https://addons.mozilla.org/api/v5/addons/';
export const cwsBase = 'https://chromewebstore.googleapis.com';

export class StoreError extends Error {}

export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new StoreError(message);
}

export function required(key: string): string {
  const value = process.env[key];
  check(value && value.trim() === value, `Check the ${key} configuration.`);
  return value;
}

export function chromeTarget() {
  const publisher = required('CWS_PUBLISHER_ID');
  check(/^[A-Za-z0-9_-]+$/.test(publisher), 'Invalid Chrome publisher ID.');
  const auth = `Bearer ${required('CWS_TOKEN')}`;
  const path = `/v2/publishers/${publisher}/items/${extensionId}`;
  return { auth, path };
}

function encode(value: object) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

export function amoAuthorization() {
  const iat = Math.floor(Date.now() / 1000);
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const claims = encode({ iss: required('AMO_ISSUER'), jti: randomUUID(), iat, exp: iat + 120 });
  const payload = `${header}.${claims}`;
  const signature = createHmac('sha256', required('AMO_SECRET'))
    .update(payload)
    .digest('base64url');
  return `JWT ${payload}.${signature}`;
}

async function readStore(url: string, authorization: string) {
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { authorization },
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    check(response.status === 200, `Store returned HTTP ${response.status}.`);
    const data: unknown = await response.json();
    check(data && typeof data === 'object', 'Invalid store response.');
    return data;
  } catch (error) {
    // Network and JSON parser errors can contain credentials or private response data.
    if (error instanceof StoreError) throw error;
    throw new StoreError('Store authentication request failed.');
  }
}

export async function checkStoreAuth(store: string) {
  if (store === 'chrome') {
    const { auth, path } = chromeTarget();
    const status = await readStore(`${cwsBase}${path}:fetchStatus`, auth);
    check('itemId' in status && status.itemId === extensionId, 'Unexpected Chrome item.');
    return;
  }
  check(store === 'firefox', 'Specify chrome or firefox.');
  // The detail endpoint is public. Only the authenticated author's list proves access.
  // Construct every page locally so credentials never follow a server-provided URL.
  for (let page = 1; page <= 100; page++) {
    // oxlint-disable-next-line no-await-in-loop -- Only request another page if the last one has a successor.
    const data = await readStore(`${amoBase}addon/?page=${page}`, amoAuthorization());
    check('results' in data && Array.isArray(data.results), 'Invalid AMO author list.');
    if (data.results.some((item) => item?.id === Number(amoId))) return;
    if (!('next' in data) || !data.next) break;
  }
  throw new StoreError('Could not confirm this add-on in the AMO author list.');
}

if (import.meta.main) {
  try {
    await checkStoreAuth(process.argv[2]);
    console.log('Read-only access to the configured listing confirmed.');
  } catch (error) {
    console.error(error instanceof StoreError ? error.message : 'Store authentication failed.');
    process.exitCode = 1;
  }
}
