import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { verifyStoreRelease } from '../verify-store-release';

const repository = 'ergofriend/new-tab-lineup';
const commit = 'b'.repeat(40);
const version = '1.2.3';
const tag = `v${version}`;
const directory = () => mkdtempSync(join(tmpdir(), 'verify-store-'));
const digest = (content: string) => createHash('sha256').update(content).digest('hex');
let temp: string;

afterEach(() => {
  rmSync(temp, { force: true, recursive: true });
});

function fixture() {
  temp = directory();
  const env = {
    RELEASE_TAG: tag,
    RUNNER_TEMP: temp,
    GITHUB_REPOSITORY: repository,
    GITHUB_REF: 'refs/heads/main',
    GITHUB_SHA: 'a'.repeat(40),
  };
  const members = {
    chrome: { manifest_version: 3, version },
    firefox: {
      manifest_version: 2,
      version,
      browser_specific_settings: { gecko: { id: 'new-tab-lineup@ergofriend.github.io' } },
    },
    sources: { name: 'new-tab-lineup', version },
  };
  const files = new Map<string, string>(
    Object.entries(members).map(
      ([target, data]) =>
        [`new-tab-lineup-${version}-${target}.zip`, JSON.stringify(data)] as const,
    ),
  );
  const checksums = [...files].map(([name, data]) => `${digest(data)}  ${name}\n`).join('');
  files.set('SHA256SUMS.txt', checksums);
  const release = {
    tag_name: tag,
    draft: false,
    prerelease: false,
    published_at: '2026-12-20T00:00:00Z',
    assets: [...files].map(([name, data]) => ({
      name,
      state: 'uploaded',
      digest: `sha256:${digest(data)}`,
    })),
  };
  const policy = { status: 'ahead', signed: true, resolved: commit };
  const attest = vi.fn<(file: string) => Promise<string>>(async () => {
    if (!policy.signed) throw new Error('No valid attestation');
    return '';
  });
  const run = vi.fn<(command: string, ...args: string[]) => Promise<string>>(
    async (command, ...args) => {
      if (command === 'api') {
        if (args[0].endsWith(`/releases/tags/${tag}`)) return JSON.stringify(release);
        if (args[0].endsWith(`/commits/refs%2Ftags%2F${tag}`)) return policy.resolved;
        if (args[0].endsWith(`/compare/${commit}...${env.GITHUB_SHA}`)) return policy.status;
      }
      if (command === 'release' && args[0] === 'download') {
        const dir = args[args.indexOf('--dir') + 1];
        for (const [name, data] of files) writeFileSync(join(dir, name), data);
        return '';
      }
      if (command === 'attestation' && args[0] === 'trusted-root') return 'fresh roots';
      if (command === 'attestation' && args[0] === 'verify') return attest(args[1]);
      throw new Error('Unexpected command');
    },
  );
  const readMember = vi.fn<(file: string, entry: string) => (typeof members)[keyof typeof members]>(
    (file, entry) => {
      if (basename(file).endsWith('sources.zip') && entry === 'package.json')
        return members.sources;
      if (entry !== 'manifest.json') throw new Error('Unexpected member');
      return basename(file).endsWith('chrome.zip') ? members.chrome : members.firefox;
    },
  );
  return {
    env,
    policy,
    attest,
    files,
    members,
    readMember,
    run,
    release,
    verify: () => verifyStoreRelease(env, run, readMember),
  };
}

describe('store release verification', () => {
  it('binds each attestation to the hosted release workflow, tag and exact commit', async () => {
    const { verify, run, files } = fixture();
    await expect(verify()).resolves.toBe(commit);
    expect(run.mock.calls.filter((args) => args[1] === 'trusted-root')).toEqual([
      ['attestation', 'trusted-root'],
    ]);
    expect(readFileSync(join(temp, 'trusted-root.jsonl'), 'utf8')).toBe('fresh roots');
    for (const name of files.keys()) {
      expect(run).toHaveBeenCalledWith(
        'attestation',
        'verify',
        join(temp, 'store-release', name),
        '--custom-trusted-root',
        join(temp, 'trusted-root.jsonl'),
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
    }
  });

  it.each([
    { RELEASE_TAG: '--repo' },
    { RELEASE_TAG: 'v1.2.3\nunsafe' },
    { GITHUB_REF: 'refs/heads/test' },
    { GITHUB_REPOSITORY: 'someone/fork' },
  ])('rejects unsafe dispatch %o before any command', async (override) => {
    const { env, run, verify } = fixture();
    Object.assign(env, override);
    await expect(verify()).rejects.toThrow('upstream');
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    { draft: true },
    { prerelease: true },
    { published_at: null },
    { tag_name: 'v9.0.0' },
    { assets: [] },
  ])('rejects ineligible releases %o', async (override) => {
    const { release, verify } = fixture();
    Object.assign(release, override);
    await expect(verify()).rejects.toThrow('published stable');
  });

  it('rejects commits outside the main history', async () => {
    const { policy, verify } = fixture();
    policy.status = 'diverged';
    await expect(verify()).rejects.toThrow('main revision');
  });

  it('rejects tag movement during verification', async () => {
    const { readMember, verify, policy, members } = fixture();
    readMember.mockImplementationOnce(() => {
      policy.resolved = 'c'.repeat(40);
      return members.chrome;
    });
    await expect(verify()).rejects.toThrow('changed during');
  });

  it('fails closed before inspecting archives when attestation verification fails', async () => {
    const { policy, verify, readMember } = fixture();
    policy.signed = false;
    await expect(verify()).rejects.toThrow('No valid attestation');
    expect(readMember).not.toHaveBeenCalled();
  });

  it('verifies in pairs and drains the failing pair before rejecting', async () => {
    const { verify, attest, readMember } = fixture();
    let active = 0;
    let peak = 0;
    attest.mockImplementation(async (file) => {
      active++;
      peak = Math.max(peak, active);
      try {
        if (file.endsWith('chrome.zip')) throw new Error('Invalid signature');
        await new Promise((resolve) => setTimeout(resolve, 5));
        return '';
      } finally {
        active--;
      }
    });
    await expect(verify()).rejects.toThrow('Invalid signature');
    expect(peak).toBe(2);
    expect(active).toBe(0);
    expect(attest).toHaveBeenCalledTimes(2);
    expect(readMember).not.toHaveBeenCalled();
  });

  it('rejects a failure in the last pair before inspecting any ZIP', async () => {
    const { verify, attest, readMember } = fixture();
    attest.mockImplementation(async (file) => {
      if (file.endsWith('sources.zip')) throw new Error('Invalid source signature');
      return '';
    });
    await expect(verify()).rejects.toThrow('Invalid source signature');
    expect(attest).toHaveBeenCalledTimes(4);
    expect(readMember).not.toHaveBeenCalled();
  });

  it('detects replacement downloads', async () => {
    const { files, verify } = fixture();
    files.set('SHA256SUMS.txt', 'replaced');
    await expect(verify()).rejects.toThrow('digest mismatch');
  });

  it('rejects malformed checksum files even if their own digest is valid', async () => {
    const { files, release, verify } = fixture();
    files.set('SHA256SUMS.txt', 'incorrect');
    release.assets[3].digest = `sha256:${digest('incorrect')}`;
    await expect(verify()).rejects.toThrow('SHA256SUMS.txt');
  });

  it.each(['chrome', 'firefox', 'sources'] as const)(
    'checks the %s version inside the ZIP',
    async (target) => {
      const { members, verify } = fixture();
      members[target].version = '0.0.1';
      await expect(verify()).rejects.toThrow('manifest');
    },
  );

  it('rejects another Firefox extension ID', async () => {
    const { members, verify } = fixture();
    members.firefox.browser_specific_settings.gecko.id = 'someone@example.com';
    await expect(verify()).rejects.toThrow('extension ID');
  });
});
