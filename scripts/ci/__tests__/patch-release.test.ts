import { expect, it, vi } from 'vitest';
import { patchRelease, verifyCI } from '../patch-release.ts';

const head = 'a'.repeat(40);
const bumped = 'b'.repeat(40);
const env = {
  GITHUB_REPOSITORY: 'ergofriend/new-tab-lineup',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_SHA: head,
  NEXT_VERSION: '0.2.1',
};
const tag = 'v0.2.1';

function fixture(version = '0.2.0', existing?: string) {
  let main = head;
  let tagged = existing;
  const run = {
    id: 101,
    head_branch: 'main',
    event: 'workflow_dispatch',
    path: '.github/workflows/ci.yml',
    status: 'completed',
    conclusion: 'success',
  };
  const api = vi.fn<(path: string, body?: object) => Promise<unknown>>(async (path) => {
    switch (path) {
      case 'git/ref/heads/main':
        return { object: { sha: main } };
      case 'git/ref/tags/v0.2.1':
        return tagged ? { object: { sha: tagged } } : null;
      case 'releases/latest':
        return { tag_name: 'v0.2.0' };
      case 'graphql':
        main = bumped;
        return { data: { createCommitOnBranch: { commit: { oid: main } } } };
      case 'actions/workflows/ci.yml/dispatches':
        return { workflow_run_id: 101 };
      case 'actions/runs/101':
        return { head_sha: main, ...run };
      case 'git/refs':
        tagged = main;
        return {};
      case 'actions/workflows/release.yml/dispatches':
        return { workflow_run_id: 102 };
      case 'actions/runs/102':
        return {
          ...run,
          id: 102,
          head_branch: tag,
          path: '.github/workflows/release.yml',
          head_sha: main,
        };
      case 'releases/tags/v0.2.1':
        return { tag_name: tag, draft: false, prerelease: false, published_at: 'now' };
      default:
        throw new Error('Unexpected GitHub API call');
    }
  });
  const start = (overrides = {}) =>
    patchRelease(
      { ...env, ...overrides },
      api,
      async () => {},
      JSON.stringify({ name: 'new-tab-lineup', version }),
    );
  return { api, run, start };
}

it('commits only the version on the expected head and waits for the exact CI and release runs', async () => {
  const { api, start } = fixture();
  await start();
  expect(api).toHaveBeenCalledWith('git/refs', { ref: 'refs/tags/v0.2.1', sha: bumped });
  expect(api).toHaveBeenCalledWith(
    'graphql',
    expect.objectContaining({
      variables: {
        input: {
          branch: { repositoryNameWithOwner: env.GITHUB_REPOSITORY, branchName: 'main' },
          expectedHeadOid: head,
          message: { headline: 'chore: release v0.2.1' },
          fileChanges: {
            additions: [
              {
                path: 'package.json',
                contents: Buffer.from(
                  JSON.stringify({ name: 'new-tab-lineup', version: '0.2.1' }, null, 2) + '\n',
                ).toString('base64'),
              },
            ],
          },
        },
      },
    }),
  );
  expect(api).toHaveBeenCalledWith('actions/workflows/ci.yml/dispatches', {
    ref: 'main',
    inputs: {},
  });
  expect(api).toHaveBeenCalledWith('actions/workflows/release.yml/dispatches', {
    ref: tag,
    inputs: { publish_ci_run: '101' },
  });
  expect(api.mock.calls.map(([path]) => path)).toEqual([
    'git/ref/heads/main',
    'releases/latest',
    'git/ref/tags/v0.2.1',
    'graphql',
    'git/ref/heads/main',
    'actions/workflows/ci.yml/dispatches',
    'actions/runs/101',
    'git/ref/heads/main',
    'git/refs',
    'git/ref/tags/v0.2.1',
    'actions/workflows/release.yml/dispatches',
    'actions/runs/102',
    'git/ref/tags/v0.2.1',
    'releases/tags/v0.2.1',
  ]);
});
it.each([undefined, head])(
  'resumes the same version without duplicating a commit or tag (%s)',
  async (existing) => {
    const { api, start } = fixture('0.2.1', existing);
    await start();
    const calls = api.mock.calls.map(([path]) => path);
    expect(calls).not.toContain('graphql');
    expect(calls.includes('git/refs')).toBe(!existing);
  },
);
it.each([
  { GITHUB_REF: 'refs/heads/other' },
  { GITHUB_REPOSITORY: 'other/repo' },
  { NEXT_VERSION: '0.2.2' },
  { NEXT_VERSION: '0.2.1;id' },
  { GITHUB_SHA: bumped },
])('stops before writing on unsafe input %j', async (overrides) => {
  const { api, start } = fixture();
  await expect(start(overrides)).rejects.toThrow(/Run Patch release|main moved|Choose the patch/);
  expect(api.mock.calls.every(([, body]) => !body)).toBe(true);
});
it('never moves an existing tag', async () => {
  const { api, start } = fixture('0.2.1', bumped);
  await expect(start()).rejects.toThrow(/conflicts/);
  expect(api.mock.calls.every(([, body]) => !body)).toBe(true);
});
it.each([
  { conclusion: 'failure' },
  { event: 'pull_request' },
  { id: 999 },
  { path: '.github/workflows/other.yml' },
  { head_branch: 'other' },
  { head_sha: 'c'.repeat(40) },
])('blocks publication on an unsuccessful or unrelated run %j', async (change) => {
  const { api, start, run } = fixture();
  Object.assign(run, change);
  await expect(start()).rejects.toThrow(/Unexpected ci run|ci did not succeed/);
  expect(api.mock.calls.map(([path]) => path)).not.toContain('git/refs');
  await expect(
    verifyCI(
      { ...env, GITHUB_REF: 'refs/tags/v0.2.1', GITHUB_SHA: bumped, PUBLISH_CI_RUN: '101' },
      api,
    ),
  ).rejects.toThrow(/Expected successful CI/);
});
it('requires explicit matching CI for manual tag publication', async () => {
  const { api } = fixture();
  const manual = { ...env, GITHUB_REF: 'refs/tags/v0.2.1', PUBLISH_CI_RUN: '101' };
  await verifyCI(manual, api);
  await expect(verifyCI({ ...manual, PUBLISH_CI_RUN: '' }, api)).rejects.toThrow(
    /Manual publication/,
  );
  await expect(verifyCI({ ...manual, GITHUB_REF: 'refs/heads/main' }, api)).rejects.toThrow(
    /Manual publication/,
  );
});
