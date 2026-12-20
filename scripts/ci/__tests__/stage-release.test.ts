import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { stageRelease, validateMetadata } from '../stage-release.ts';

const tempDirs: string[] = [];

async function createTempProject(
  pkg: Record<string, unknown> = { name: 'new-tab-lineup', version: '0.1.1' },
) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'stage-release-test-'));
  tempDirs.push(dir);
  await writeFile(path.join(dir, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
  return dir;
}

async function createBuiltOutput(
  rootDir: string,
  options: {
    name?: string;
    version?: string;
    chromeManifest?: Record<string, unknown>;
    firefoxManifest?: Record<string, unknown>;
  } = {},
) {
  const name = options.name ?? 'new-tab-lineup';
  const version = options.version ?? '0.1.1';
  const outputDir = path.join(rootDir, '.output');

  await mkdir(path.join(outputDir, 'chrome-mv3'), { recursive: true });
  await mkdir(path.join(outputDir, 'firefox-mv2'), { recursive: true });

  await writeFile(
    path.join(outputDir, 'chrome-mv3', 'manifest.json'),
    JSON.stringify(options.chromeManifest ?? { manifest_version: 3, version }),
    'utf8',
  );
  await writeFile(
    path.join(outputDir, 'firefox-mv2', 'manifest.json'),
    JSON.stringify(options.firefoxManifest ?? { manifest_version: 2, version }),
    'utf8',
  );

  await writeFile(path.join(outputDir, `${name}-${version}-chrome.zip`), 'chrome-zip-bytes');
  await writeFile(path.join(outputDir, `${name}-${version}-firefox.zip`), 'firefox-zip-bytes');
  await writeFile(path.join(outputDir, `${name}-${version}-sources.zip`), 'sources-zip-bytes');
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('validateMetadata', () => {
  it('accepts a matching semantic version tag on push', async () => {
    const dir = await createTempProject();
    const meta = await validateMetadata({
      rootDir: dir,
      env: { EVENT_NAME: 'push', REF_TYPE: 'tag', REF_NAME: 'v0.1.1' },
    });

    expect(meta).toEqual({ name: 'new-tab-lineup', version: '0.1.1', tag: 'v0.1.1' });
  });

  it('rejects malformed release tag formats', async () => {
    const dir = await createTempProject();

    await expect(
      validateMetadata({
        rootDir: dir,
        env: { EVENT_NAME: 'push', REF_TYPE: 'tag', REF_NAME: 'v0.1.1-rc1' },
      }),
    ).rejects.toThrow('Invalid release tag format');

    await expect(
      validateMetadata({
        rootDir: dir,
        env: { EVENT_NAME: 'push', REF_TYPE: 'tag', REF_NAME: '0.1.1' },
      }),
    ).rejects.toThrow('Invalid release tag format');
  });

  it('rejects a tag that does not match package.json version', async () => {
    const dir = await createTempProject();

    await expect(
      validateMetadata({
        rootDir: dir,
        env: { EVENT_NAME: 'push', REF_TYPE: 'tag', REF_NAME: 'v0.2.0' },
      }),
    ).rejects.toThrow('Tag v0.2.0 does not match package.json version 0.1.1');
  });

  it('rejects a non-tag ref on push events', async () => {
    const dir = await createTempProject();

    await expect(
      validateMetadata({
        rootDir: dir,
        env: { EVENT_NAME: 'push', REF_TYPE: 'branch', REF_NAME: 'main' },
      }),
    ).rejects.toThrow('Expected tag ref on push event');
  });

  it('allows workflow_dispatch dry-run on a branch and validates when triggered on a tag', async () => {
    const dir = await createTempProject();

    const branchMeta = await validateMetadata({
      rootDir: dir,
      env: { EVENT_NAME: 'workflow_dispatch', REF_TYPE: 'branch', REF_NAME: 'main' },
    });
    expect(branchMeta).toEqual({ name: 'new-tab-lineup', version: '0.1.1', tag: 'v0.1.1' });

    const tagMeta = await validateMetadata({
      rootDir: dir,
      env: { EVENT_NAME: 'workflow_dispatch', REF_TYPE: 'tag', REF_NAME: 'v0.1.1' },
    });
    expect(tagMeta).toEqual({ name: 'new-tab-lineup', version: '0.1.1', tag: 'v0.1.1' });

    await expect(
      validateMetadata({
        rootDir: dir,
        env: { EVENT_NAME: 'workflow_dispatch', REF_TYPE: 'tag', REF_NAME: 'v9.9.9' },
      }),
    ).rejects.toThrow('does not match package.json version');
  });

  it('rejects invalid package.json name or version', async () => {
    const badNameDir = await createTempProject({ name: '../evil', version: '0.1.1' });
    await expect(validateMetadata({ rootDir: badNameDir, env: {} })).rejects.toThrow(
      'Invalid package.json name',
    );

    const badVerDir = await createTempProject({ name: 'new-tab-lineup', version: '0.1.1-beta.1' });
    await expect(validateMetadata({ rootDir: badVerDir, env: {} })).rejects.toThrow(
      'Invalid package.json version',
    );
  });

  it('writes outputs to GITHUB_OUTPUT in --validate mode', async () => {
    const dir = await createTempProject();
    const outputFile = path.join(dir, 'github-output.txt');
    await writeFile(outputFile, '', 'utf8');

    execFileSync(
      process.execPath,
      [path.join(import.meta.dirname, '../stage-release.ts'), '--validate'],
      {
        cwd: dir,
        env: { EVENT_NAME: 'push', REF_TYPE: 'tag', REF_NAME: 'v0.1.1', GITHUB_OUTPUT: outputFile },
      },
    );

    const written = await readFile(outputFile, 'utf8');
    expect(written).toBe('version=0.1.1\ntag=v0.1.1\npackage_name=new-tab-lineup\n');
  });
});

describe('stageRelease', () => {
  it('stages all three zips and SHA256SUMS.txt under .output/release-assets', async () => {
    const dir = await createTempProject();
    await createBuiltOutput(dir);

    const result = await stageRelease(
      { name: 'new-tab-lineup', version: '0.1.1', tag: 'v0.1.1' },
      { rootDir: dir },
    );

    expect(result.stagingDir).toBe(path.join(dir, '.output', 'release-assets'));

    const files = (await readdir(result.stagingDir)).toSorted();
    expect(files).toEqual([
      'SHA256SUMS.txt',
      'new-tab-lineup-0.1.1-chrome.zip',
      'new-tab-lineup-0.1.1-firefox.zip',
      'new-tab-lineup-0.1.1-sources.zip',
    ]);

    const checksumText = await readFile(result.checksumPath, 'utf8');
    expect(checksumText.endsWith('\n')).toBe(true);
    const lines = checksumText.trimEnd().split('\n');
    expect(lines).toHaveLength(3);

    const expectedOrder = [
      'new-tab-lineup-0.1.1-chrome.zip',
      'new-tab-lineup-0.1.1-firefox.zip',
      'new-tab-lineup-0.1.1-sources.zip',
    ];
    const actualDigests = await Promise.all(
      expectedOrder.map(async (fileName) => {
        const bytes = await readFile(path.join(result.stagingDir, fileName));
        return createHash('sha256').update(bytes).digest('hex');
      }),
    );
    for (const [index, line] of lines.entries()) {
      const match = line.match(/^([0-9a-f]{64}) {2}(.+)$/);
      expect(match).not.toBeNull();
      expect(match?.[2]).toBe(expectedOrder[index]);
      expect(match?.[1]).toBe(actualDigests[index]);
    }
  });

  it('rejects manifest version or manifest_version mismatches', async () => {
    const dirWrongVersion = await createTempProject();
    await createBuiltOutput(dirWrongVersion, {
      chromeManifest: { manifest_version: 3, version: '0.1.0' },
    });
    await expect(
      stageRelease(
        { name: 'new-tab-lineup', version: '0.1.1', tag: 'v0.1.1' },
        { rootDir: dirWrongVersion },
      ),
    ).rejects.toThrow('Manifest mismatch');

    const dirWrongMv = await createTempProject();
    await createBuiltOutput(dirWrongMv, {
      firefoxManifest: { manifest_version: 3, version: '0.1.1' },
    });
    await expect(
      stageRelease(
        { name: 'new-tab-lineup', version: '0.1.1', tag: 'v0.1.1' },
        { rootDir: dirWrongMv },
      ),
    ).rejects.toThrow('Manifest mismatch');
  });

  it('rejects an empty zip before replacing any staged assets', async () => {
    const dir = await createTempProject();
    await createBuiltOutput(dir);
    const meta = { name: 'new-tab-lineup', version: '0.1.1', tag: 'v0.1.1' };
    const { stagingDir, checksumPath } = await stageRelease(meta, { rootDir: dir });
    const checksums = await readFile(checksumPath, 'utf8');
    const chrome = 'new-tab-lineup-0.1.1-chrome.zip';
    await writeFile(path.join(dir, '.output', chrome), 'updated-chrome');
    await writeFile(path.join(dir, '.output', 'new-tab-lineup-0.1.1-sources.zip'), '');

    await expect(stageRelease(meta, { rootDir: dir })).rejects.toThrow(
      'Missing or invalid release zip',
    );
    expect(await readFile(checksumPath, 'utf8')).toBe(checksums);
    expect(await readFile(path.join(stagingDir, chrome), 'utf8')).toBe('chrome-zip-bytes');
  });

  it('rejects symlinked zip entries', async () => {
    const dir = await createTempProject();
    await createBuiltOutput(dir);

    const chromeZip = path.join(dir, '.output', 'new-tab-lineup-0.1.1-chrome.zip');
    await rm(chromeZip);

    const targetFile = path.join(dir, 'outside.zip');
    await writeFile(targetFile, 'external-data');
    try {
      await symlink(targetFile, chromeZip);
    } catch (error) {
      const isEperm =
        typeof error === 'object' && error !== null && 'code' in error && error.code === 'EPERM';
      if (!isEperm) throw error;
      const targetDir = path.join(dir, 'outside-dir');
      await mkdir(targetDir);
      await symlink(targetDir, chromeZip, 'junction');
    }

    await expect(
      stageRelease({ name: 'new-tab-lineup', version: '0.1.1', tag: 'v0.1.1' }, { rootDir: dir }),
    ).rejects.toThrow('Missing or invalid release zip');
  });
});
