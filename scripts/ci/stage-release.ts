import { createHash } from 'node:crypto';
import { copyFileSync, lstatSync, readFileSync } from 'node:fs';
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const PACKAGE_NAME_RE = /^[a-z0-9-]+$/;
const SEMVER_RE = /^[0-9]+\.[0-9]+\.[0-9]+$/;
const TAG_RE = /^v[0-9]+\.[0-9]+\.[0-9]+$/;

export interface ReleaseMetadata {
  name: string;
  version: string;
  tag: string;
}

export interface StagedRelease {
  stagingDir: string;
  checksumPath: string;
  zipFiles: string[];
}

async function readJson(filePath: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(filePath, 'utf8'));
}

export async function validateMetadata({
  rootDir = process.cwd(),
  env = process.env,
}: { rootDir?: string; env?: NodeJS.ProcessEnv } = {}): Promise<ReleaseMetadata> {
  const { name, version } = await readJson(path.join(rootDir, 'package.json'));

  if (typeof name !== 'string' || !PACKAGE_NAME_RE.test(name)) {
    throw new Error(`Invalid package.json name: ${String(name)}`);
  }
  if (typeof version !== 'string' || !SEMVER_RE.test(version)) {
    throw new Error(`Invalid package.json version (expected X.Y.Z): ${String(version)}`);
  }

  const eventName = env.EVENT_NAME ?? '';
  const refType = env.REF_TYPE ?? '';
  const refName = env.REF_NAME ?? '';
  const expectedTag = `v${version}`;

  if (eventName === 'push' || refType === 'tag') {
    if (refType !== 'tag') {
      throw new Error(`Expected tag ref on push event, got: ${refType}`);
    }
    if (!TAG_RE.test(refName)) {
      throw new Error(`Invalid release tag format (expected vX.Y.Z): ${refName}`);
    }
    if (refName !== expectedTag) {
      throw new Error(`Tag ${refName} does not match package.json version ${version}`);
    }
  }

  return { name, version, tag: expectedTag };
}

export async function verifyManifest(
  manifestPath: string,
  expectedManifestVersion: number,
  expectedVersion: string,
) {
  const manifest = await readJson(manifestPath);
  if (
    manifest.manifest_version !== expectedManifestVersion ||
    manifest.version !== expectedVersion
  ) {
    throw new Error(
      `Manifest mismatch at ${manifestPath}: manifest_version=${String(manifest.manifest_version)}, version=${String(manifest.version)} (expected MV${expectedManifestVersion}, ${expectedVersion})`,
    );
  }
}

export async function stageRelease(
  meta: ReleaseMetadata,
  { rootDir = process.cwd() } = {},
): Promise<StagedRelease> {
  const outputDir = path.join(rootDir, '.output');
  await verifyManifest(path.join(outputDir, 'chrome-mv3', 'manifest.json'), 3, meta.version);
  await verifyManifest(path.join(outputDir, 'firefox-mv2', 'manifest.json'), 2, meta.version);

  const zipFiles = [
    `${meta.name}-${meta.version}-chrome.zip`,
    `${meta.name}-${meta.version}-firefox.zip`,
    `${meta.name}-${meta.version}-sources.zip`,
  ];

  for (const fileName of zipFiles) {
    const src = path.join(outputDir, fileName);
    const stat = lstatSync(src);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size === 0) {
      throw new Error(`Missing or invalid release zip: ${src}`);
    }
  }

  const stagingDir = path.join(outputDir, 'release-assets');
  await rm(stagingDir, { recursive: true, force: true });
  await mkdir(stagingDir, { recursive: true });

  const checksumLines = zipFiles.map((fileName) => {
    const dest = path.join(stagingDir, fileName);
    copyFileSync(path.join(outputDir, fileName), dest);
    const digest = createHash('sha256').update(readFileSync(dest)).digest('hex');
    return `${digest}  ${fileName}`;
  });

  const checksumPath = path.join(stagingDir, 'SHA256SUMS.txt');
  await writeFile(checksumPath, `${checksumLines.join('\n')}\n`, 'utf8');

  return { stagingDir, checksumPath, zipFiles };
}

export async function runCli(
  argv = process.argv.slice(2),
  env = process.env,
  rootDir = process.cwd(),
) {
  const mode = argv[0] ?? '--stage';
  if (mode !== '--validate' && mode !== '--stage') {
    throw new Error(`Unknown mode: ${mode} (expected --validate or --stage)`);
  }

  const meta = await validateMetadata({ rootDir, env });

  if (mode === '--validate') {
    if (env.GITHUB_OUTPUT) {
      await appendFile(
        env.GITHUB_OUTPUT,
        `version=${meta.version}\ntag=${meta.tag}\npackage_name=${meta.name}\n`,
        'utf8',
      );
    }
    return meta;
  }

  return stageRelease(meta, { rootDir });
}

if (import.meta.main) {
  try {
    await runCli();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
