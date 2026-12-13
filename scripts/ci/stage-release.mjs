import { createHash } from 'node:crypto';
import { appendFile, copyFile, lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const PACKAGE_NAME_RE = /^[a-z0-9-]+$/;
const SEMVER_RE = /^[0-9]+\.[0-9]+\.[0-9]+$/;
const TAG_RE = /^v[0-9]+\.[0-9]+\.[0-9]+$/;

async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, 'utf8'));
}

export async function validateMetadata({ rootDir = process.cwd(), env = process.env } = {}) {
  const pkg = await readJson(path.join(rootDir, 'package.json'));
  const { name, version } = pkg;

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

export async function verifyManifest(manifestPath, expectedManifestVersion, expectedVersion) {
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

async function sha256File(filePath) {
  const content = await readFile(filePath);
  return createHash('sha256').update(content).digest('hex');
}

export async function stageRelease(meta, { rootDir = process.cwd() } = {}) {
  const outputDir = path.join(rootDir, '.output');
  await verifyManifest(path.join(outputDir, 'chrome-mv3', 'manifest.json'), 3, meta.version);
  await verifyManifest(path.join(outputDir, 'firefox-mv2', 'manifest.json'), 2, meta.version);

  const zipFiles = [
    `${meta.name}-${meta.version}-chrome.zip`,
    `${meta.name}-${meta.version}-firefox.zip`,
    `${meta.name}-${meta.version}-sources.zip`,
  ];

  const stagingDir = path.join(outputDir, 'release-assets');
  await rm(stagingDir, { recursive: true, force: true });
  await mkdir(stagingDir, { recursive: true });

  const checksumLines = await Promise.all(
    zipFiles.map(async (fileName) => {
      const src = path.join(outputDir, fileName);
      const stat = await lstat(src);
      if (stat.isSymbolicLink() || !stat.isFile() || stat.size === 0) {
        throw new Error(`Missing or invalid release zip: ${src}`);
      }
      const dest = path.join(stagingDir, fileName);
      await copyFile(src, dest);
      const digest = await sha256File(dest);
      return `${digest}  ${fileName}`;
    }),
  );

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

const isEntrypoint =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  runCli().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
