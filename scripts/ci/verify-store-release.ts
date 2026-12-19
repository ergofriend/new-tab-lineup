import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { promisify } from 'node:util';

const repository = 'ergofriend/new-tab-lineup';
const sha = /^[a-f0-9]{40}$/;
const checksums = 'SHA256SUMS.txt';

type Release = {
  tag_name: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at: string | null;
  assets: { name: string; digest: string; state: string }[];
};

class VerificationError extends Error {}

const execute = promisify(execFile);

async function gh(...args: string[]) {
  try {
    const { stdout } = await execute('gh', args, { encoding: 'utf8', windowsHide: true });
    return stdout.trim();
  } catch {
    // Never echo command output from an untrusted release into workflow logs.
    throw new VerificationError(
      `GitHub ${args[0]} failed. Check release access and build provenance.`,
    );
  }
}

function archiveJson(file: string, entry: string) {
  // Read a fixed member to stdout only. Do not extract or execute release content.
  const windows = process.platform === 'win32';
  return JSON.parse(
    execFileSync(windows ? 'tar' : 'unzip', [windows ? '-xOf' : '-p', file, entry], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH },
      maxBuffer: 128 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );
}

export async function verifyStoreRelease(env = process.env, run = gh, readMember = archiveJson) {
  const { RELEASE_TAG: tag, RUNNER_TEMP: temp, GITHUB_SHA: main } = env;
  if (
    !tag ||
    !/^v[0-9]+\.[0-9]+\.[0-9]+$/.test(tag) ||
    !temp ||
    env.GITHUB_REPOSITORY !== repository ||
    env.GITHUB_REF !== 'refs/heads/main' ||
    !main ||
    !sha.test(main)
  ) {
    throw new VerificationError(
      'Expected a vX.Y.Z release and a main workflow in the upstream repository.',
    );
  }
  const version = tag.slice(1);
  const zipNames = ['chrome', 'firefox', 'sources'].map(
    (target) => `new-tab-lineup-${version}-${target}.zip`,
  );
  const names = [checksums, ...zipNames];
  const api = (path: string, ...args: string[]) =>
    run('api', `repos/${repository}/${path}`, ...args);
  const release: Release = JSON.parse(await api(`releases/tags/${tag}`));
  if (
    release.tag_name !== tag ||
    release.draft !== false ||
    release.prerelease !== false ||
    !release.published_at ||
    release.assets.length !== names.length ||
    !names.every((name) =>
      release.assets.some((asset) => asset.name === name && asset.state === 'uploaded'),
    )
  ) {
    throw new VerificationError(
      'Expected a published stable release with exactly the four release assets.',
    );
  }

  const tagCommit = () => api(`commits/refs%2Ftags%2F${tag}`, '--jq', '.sha');
  const commit = await tagCommit();
  if (
    !sha.test(commit) ||
    !['ahead', 'identical'].includes(await api(`compare/${commit}...${main}`, '--jq', '.status'))
  ) {
    throw new VerificationError('Release commit is not part of this main revision.');
  }

  const dir = join(temp, 'store-release');
  mkdirSync(dir, { mode: 0o700 });
  await run(
    'release',
    'download',
    tag,
    '--repo',
    repository,
    '--dir',
    dir,
    ...names.flatMap((name) => ['--pattern', name]),
  );

  const digests = new Map<string, string>();
  for (const name of names) {
    const file = join(dir, name);
    const digest = createHash('sha256').update(readFileSync(file)).digest('hex');
    if (!release.assets.some((item) => item.name === name && item.digest === `sha256:${digest}`)) {
      throw new VerificationError(`Release digest mismatch for ${name}.`);
    }
    digests.set(name, digest);
  }

  // Fetch fresh TUF-verified roots once. Concurrent gh processes otherwise race
  // when updating their shared Sigstore cache.
  const root = join(temp, 'trusted-root.jsonl');
  writeFileSync(root, await run('attestation', 'trusted-root'), { flag: 'wx', mode: 0o600 });
  const verify = (name: string) =>
    run(
      'attestation',
      'verify',
      join(dir, name),
      '--custom-trusted-root',
      root,
      '--repo',
      repository,
      '--signer-workflow',
      `${repository}/.github/workflows/release.yml`,
      '--source-ref',
      `refs/tags/${tag}`,
      '--source-digest',
      commit,
      '--signer-digest',
      commit,
      '--deny-self-hosted-runners',
    );
  for (let i = 0; i < names.length; i += 2) {
    // oxlint-disable-next-line no-await-in-loop -- Limit gh to two processes and drain each pair before continuing.
    const results = await Promise.allSettled(names.slice(i, i + 2).map(verify));
    for (const result of results) {
      if (result.status === 'rejected') throw result.reason;
    }
  }

  const expected = zipNames.map((name) => `${digests.get(name)}  ${name}\n`).join('');
  if (readFileSync(join(dir, checksums), 'utf8') !== expected) {
    throw new VerificationError('SHA256SUMS.txt does not match the release packages.');
  }
  const chrome = readMember(join(dir, zipNames[0]), 'manifest.json');
  const firefox = readMember(join(dir, zipNames[1]), 'manifest.json');
  const sources = readMember(join(dir, zipNames[2]), 'package.json');
  if (
    chrome.manifest_version !== 3 ||
    chrome.version !== version ||
    firefox.manifest_version !== 2 ||
    firefox.version !== version ||
    firefox.browser_specific_settings?.gecko?.id !== 'new-tab-lineup@ergofriend.github.io' ||
    sources.name !== 'new-tab-lineup' ||
    sources.version !== version
  ) {
    throw new VerificationError('Unexpected browser manifest, extension ID, or source package.');
  }
  if ((await tagCommit()) !== commit)
    throw new VerificationError('Release tag changed during verification.');
  return commit;
}

if (import.meta.main) {
  try {
    console.log(`Verified all store packages at ${await verifyStoreRelease()}.`);
  } catch (error) {
    // Node may include archive contents in parse errors.
    console.error(
      error instanceof VerificationError ? error.message : 'Invalid release metadata or archive.',
    );
    process.exitCode = 1;
  }
}
