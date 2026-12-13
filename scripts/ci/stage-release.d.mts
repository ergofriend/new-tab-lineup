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

export function validateMetadata(options?: {
  rootDir?: string;
  env?: Record<string, string | undefined>;
}): Promise<ReleaseMetadata>;

export function verifyManifest(
  manifestPath: string,
  expectedManifestVersion: number,
  expectedVersion: string,
): Promise<void>;

export function stageRelease(
  meta: ReleaseMetadata,
  options?: { rootDir?: string },
): Promise<StagedRelease>;

export function runCli(
  argv?: string[],
  env?: Record<string, string | undefined>,
  rootDir?: string,
): Promise<ReleaseMetadata | StagedRelease>;
