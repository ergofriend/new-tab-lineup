import { expect, it, vi } from 'vitest';
import { cleanupCandidate, patchRelease, verifyCI } from '../patch-release.ts';

const head = 'a'.repeat(40);
const bumped = 'b'.repeat(40);
const absent = '0'.repeat(40);
const candidate = 'release-check-789-2';
const temporary = `refs/heads/${candidate}`;
const env = {
  GITHUB_REPOSITORY: 'ergofriend/new-tab-lineup',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_SHA: head,
  NEXT_VERSION: '0.2.1',
  GITHUB_RUN_ID: '789',
  GITHUB_RUN_ATTEMPT: '2',
  REPOSITORY_NODE_ID: 'repo-id',
};
const tag = 'v0.2.1';

function fixture(version = '0.2.0', existing?: string) {
  const refs = new Map([['refs/heads/main', head]]);
  const tagRef = 'refs/tags/' + tag;
  if (existing) refs.set(tagRef, existing);
  const output = vi.fn<(line: string) => void>();
  const run = {
    id: 101,
    run_attempt: 1,
    head_branch: version === '0.2.0' ? candidate : 'main',
    head_sha: version === '0.2.0' ? bumped : head,
    event: 'workflow_dispatch',
    path: '.github/workflows/ci.yml',
    status: 'completed',
    conclusion: 'success',
  };
  const gate = {
    context: 'CI gate',
    state: 'success',
    creator: { id: 41898282 },
    target_url: `https://github.com/${env.GITHUB_REPOSITORY}/actions/runs/101/attempts/1`,
  };
  const statuses = [gate];
  const api = vi.fn<(path: string, body?: object) => Promise<unknown>>(async (path, body) => {
    switch (path) {
      case 'git/ref/heads/main':
        return { object: { sha: refs.get('refs/heads/main') } };
      case 'git/ref/tags/v0.2.1':
        return refs.has(tagRef) ? { object: { sha: refs.get(tagRef) } } : null;
      case 'releases/latest':
        return { tag_name: 'v0.2.0' };
      case 'graphql': {
        const request: {
          variables?: {
            input: {
              refUpdates?: { name: string; beforeOid: string; afterOid: string }[];
              repositoryId?: string;
            };
          };
        } = body ?? {};
        const input = request.variables?.input;
        if (!input) throw new Error('Missing GraphQL input');
        if (input.refUpdates) {
          if (input.repositoryId !== env.REPOSITORY_NODE_ID) throw new Error('Wrong repository');
          for (const { name, beforeOid } of input.refUpdates)
            if ((refs.get(name) ?? absent) !== beforeOid) throw new Error('Ref changed');
          for (const { name, afterOid } of input.refUpdates) {
            if (afterOid === absent) refs.delete(name);
            else refs.set(name, afterOid);
          }
          return { data: { updateRefs: { clientMutationId: null } } };
        }
        if (refs.get(temporary) !== head) throw new Error('Missing candidate');
        refs.set(temporary, bumped);
        return { data: { createCommitOnBranch: { commit: { oid: bumped } } } };
      }
      case 'actions/workflows/ci.yml/dispatches':
        return { workflow_run_id: 101 };
      case 'actions/runs/101':
        return run;
      case `commits/${bumped}/statuses?per_page=100`:
        return statuses;
      case 'git/refs':
        refs.set(tagRef, head);
        return {};
      case 'actions/workflows/release.yml/dispatches':
        return { workflow_run_id: 102 };
      case 'actions/runs/102':
        return {
          ...run,
          id: 102,
          head_branch: tag,
          path: '.github/workflows/release.yml',
          head_sha: refs.get('refs/heads/main'),
        };
      case 'releases/tags/v0.2.1':
        return { tag_name: tag, draft: false, prerelease: false, published_at: 'now' };
      default:
        throw new Error('Unexpected GitHub API call');
    }
  });
  const pause = vi.fn<() => Promise<void>>(async () => {});
  const start = (overrides = {}) =>
    patchRelease(
      { ...env, ...overrides },
      api,
      pause,
      JSON.stringify({ name: 'new-tab-lineup', version }),
      output,
    );
  return { api, run, start, refs, output, pause, statuses };
}

it('commits only the version on the expected head and waits for the exact CI and release runs', async () => {
  const { api, start, refs, output } = fixture();
  await start();
  expect(Object.fromEntries(refs)).toEqual({
    'refs/heads/main': bumped,
    'refs/tags/v0.2.1': bumped,
  });
  expect(output.mock.calls.flat()).toEqual([
    `candidate_sha=${head}`,
    `candidate_sha=${bumped}`,
    'promoted=true',
  ]);
  expect(api).toHaveBeenCalledWith(
    'graphql',
    expect.objectContaining({
      variables: {
        input: {
          branch: { repositoryNameWithOwner: env.GITHUB_REPOSITORY, branchName: candidate },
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
    ref: candidate,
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
    'graphql',
    'actions/workflows/ci.yml/dispatches',
    'actions/runs/101',
    `commits/${bumped}/statuses?per_page=100`,
    'graphql',
    'git/ref/heads/main',
    'git/ref/tags/v0.2.1',
    'actions/workflows/release.yml/dispatches',
    'actions/runs/102',
    'git/ref/tags/v0.2.1',
    'releases/tags/v0.2.1',
  ]);
});

it.each([
  ['missing', null],
  ['unrelated', { context: 'Other' }],
  ['pending', { state: 'pending' }],
  ['failed', { state: 'failure' }],
  ['another author', { creator: { id: 123 } }],
  [
    'another run',
    { target_url: `https://github.com/${env.GITHUB_REPOSITORY}/actions/runs/102/attempts/1` },
  ],
] as const)(
  'does not promote a successful workflow with a %s candidate status',
  async (_, change) => {
    const { api, start, refs, statuses } = fixture();
    if (change) Object.assign(statuses[0], change);
    else statuses.length = 0;
    await expect(start()).rejects.toThrow('CI gate commit status');
    expect(Object.fromEntries(refs)).toEqual({ 'refs/heads/main': head, [temporary]: bumped });
    expect(api.mock.calls.map(([path]) => path)).not.toContain(
      'actions/workflows/release.yml/dispatches',
    );
  },
);

it('refuses a stale status even when an older one matches the successful attempt', async () => {
  const { start, run, statuses } = fixture();
  run.run_attempt = 2;
  statuses.push({
    ...statuses[0],
    target_url: statuses[0].target_url.replace('attempts/1', 'attempts/2'),
  });
  await expect(start()).rejects.toThrow('CI gate commit status');
});

it('accepts a successful retry with an updated CI gate status', async () => {
  const { start, run, statuses, refs } = fixture();
  run.run_attempt = 2;
  statuses.unshift(
    { ...statuses[0], context: 'Other' },
    { ...statuses[0], target_url: statuses[0].target_url.replace('attempts/1', 'attempts/2') },
  );
  await start();
  expect(refs.get('refs/heads/main')).toBe(bumped);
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
  { GITHUB_RUN_ATTEMPT: '1/other' },
  { GITHUB_RUN_ID: '0' },
  { REPOSITORY_NODE_ID: '' },
])('stops before writing on unsafe input %j', async (overrides) => {
  const { api, start } = fixture();
  await expect(start(overrides)).rejects.toThrow(
    /Run Patch release|main moved|Choose the patch|Invalid release run/,
  );
  expect(api.mock.calls.every(([, body]) => !body)).toBe(true);
});
it('rejects an invalid package manifest before writing', async () => {
  const { api, pause, output } = fixture();
  await expect(patchRelease(env, api, pause, '{}', output)).rejects.toThrow(
    'Missing package version.',
  );
  expect(api.mock.calls.every(([, body]) => !body)).toBe(true);
});
it.each([
  ['0.2.1', bumped],
  ['0.2.0', head],
  ['0.1.9', undefined],
] as const)('rejects a conflicting manifest or tag (%s, %s)', async (version, existing) => {
  const { api, start } = fixture(version, existing);
  await expect(start()).rejects.toThrow(/conflicts/);
  expect(api.mock.calls.every(([, body]) => !body)).toBe(true);
});
it.each([
  { conclusion: 'failure' },
  { conclusion: 'cancelled' },
  { event: 'pull_request' },
  { id: 999 },
  { path: '.github/workflows/other.yml' },
  { head_branch: 'other' },
  { head_sha: 'c'.repeat(40) },
])('blocks publication on an unsuccessful or unrelated run %j', async (change) => {
  const { api, start, run, refs, output } = fixture();
  Object.assign(run, change);
  await expect(start()).rejects.toThrow(/Unexpected ci run|ci did not succeed/);
  expect(Object.fromEntries(refs)).toEqual({ 'refs/heads/main': head, [temporary]: bumped });
  expect(output).toHaveBeenLastCalledWith(`candidate_sha=${bumped}`);
  await cleanupCandidate({ ...env, CANDIDATE_SHA: bumped }, api);
  expect(Object.fromEntries(refs)).toEqual({ 'refs/heads/main': head });
  expect(api.mock.calls.map(([path]) => path)).not.toContain('git/refs');
  await expect(
    verifyCI(
      { ...env, GITHUB_REF: 'refs/tags/v0.2.1', GITHUB_SHA: bumped, PUBLISH_CI_RUN: '101' },
      api,
    ),
  ).rejects.toThrow(/Expected successful CI/);
});
it('requires explicit matching CI for manual tag publication', async () => {
  const { api, run } = fixture('0.2.1');
  const manual = { ...env, GITHUB_REF: 'refs/tags/v0.2.1', PUBLISH_CI_RUN: '101' };
  await verifyCI(manual, api);
  run.head_branch = candidate;
  await verifyCI(manual, api);
  run.head_branch = 'release-check-789-other';
  await expect(verifyCI(manual, api)).rejects.toThrow(/Expected successful CI/);
  await expect(verifyCI({ ...manual, PUBLISH_CI_RUN: '' }, api)).rejects.toThrow(
    /Manual publication/,
  );
  await expect(verifyCI({ ...manual, GITHUB_REF: 'refs/heads/main' }, api)).rejects.toThrow(
    /Manual publication/,
  );
});

it.each(['refs/heads/main', temporary, 'refs/tags/v0.2.1'])(
  'refuses to overwrite a concurrent change to %s',
  async (ref) => {
    const { api, start, pause, refs } = fixture();
    const other = 'c'.repeat(40);
    pause.mockImplementationOnce(async () => {
      refs.set(ref, other);
    });
    await expect(start()).rejects.toThrow('Ref changed');
    expect(refs.get(ref)).toBe(other);
    expect(refs.get('refs/heads/main')).toBe(ref === 'refs/heads/main' ? other : head);
    expect(refs.get('refs/tags/v0.2.1')).toBe(ref === 'refs/tags/v0.2.1' ? other : undefined);
    const cleanup = await cleanupCandidate({ ...env, CANDIDATE_SHA: bumped }, api).catch(
      (error: Error) => error.message,
    );
    expect(cleanup).toBe(ref === temporary ? 'Ref changed' : undefined);
    expect(refs.get(ref)).toBe(other);
  },
);

it('leaves pre-existing release candidates alone', async () => {
  const { refs, start, output } = fixture();
  refs.set(temporary, head);
  await expect(start()).rejects.toThrow('Ref changed');
  expect(output).not.toHaveBeenCalled();
});

it('rejects a successful candidate run until its exact SHA reaches main', async () => {
  const { api, refs } = fixture();
  const manual = {
    ...env,
    GITHUB_REF: 'refs/tags/v0.2.1',
    GITHUB_SHA: bumped,
    PUBLISH_CI_RUN: '101',
  };
  await expect(verifyCI(manual, api)).rejects.toThrow(/Expected successful CI/);
  refs.set('refs/heads/main', bumped);
  await verifyCI(manual, api);
  await expect(verifyCI({ ...manual, GITHUB_SHA: head }, api)).rejects.toThrow(
    /Expected successful CI/,
  );
});

it('leaves main and the tag unchanged when a candidate CI run times out', async () => {
  const { api, refs, start, run } = fixture();
  run.status = 'in_progress';
  await expect(start()).rejects.toThrow('Timed out waiting for ci');
  await cleanupCandidate({ ...env, CANDIDATE_SHA: bumped }, api);
  expect(Object.fromEntries(refs)).toEqual({ 'refs/heads/main': head });
});
