import { expect, it, vi } from 'vitest';
import { requestAutoMerge, checkAutoMerge } from '../dependabot-merge.ts';

const repo = { full_name: 'ergofriend/new-tab-lineup' };
const bot = { id: 49699333, login: 'dependabot[bot]' };
const sha = 'b'.repeat(40);
const old = 'a'.repeat(40);
const dependency = (name: string, type: string) => `- dependency-name: ${name}
  dependency-version: 7.2.1
  dependency-type: direct:development
  update-type: version-update:semver-${type}
  dependency-group: group`;
const trailer = (...items: string[]) => `Bump dependencies

---
updated-dependencies:
${items.join('\n')}
...

Signed-off-by: dependabot[bot] <support@github.com>`;

function setup(actions = false) {
  const branch = actions
    ? 'dependabot/github_actions/actions-abc'
    : 'dependabot/npm_and_yarn/dev-abc';
  const pr = {
    number: 3,
    state: 'open',
    draft: false,
    user: { ...bot },
    head: { repo, sha, ref: branch },
    base: { repo, sha: old, ref: 'main' },
    commits: 1,
    changed_files: 1,
    node_id: 'PR_3',
    auto_merge: null as { merge_method: string } | null | undefined,
    mergeable_state: 'unknown',
  };
  const ci = {
    id: 21,
    run_attempt: 1,
    workflow_id: 452547681,
    event: 'pull_request',
    path: '.github/workflows/ci.yml',
    head_repository: repo,
    head_branch: branch,
    head_sha: sha,
    actor: { ...bot },

    pull_requests: [{ number: 3, head: { sha, ref: branch }, base: { ref: 'main' } }],
  };
  const commit = {
    sha,
    parents: [{ sha: old }],
    author: { ...bot },
    committer: { id: 19864447, login: 'web-flow' },
    commit: {
      verification: { verified: true },
      message: actions
        ? trailer(dependency('actions/checkout', 'minor'))
        : trailer(dependency('foo', 'minor'), dependency("'@org/bar'", 'patch')),
    },
  };
  const file = actions
    ? {
        filename: '.github/workflows/ci.yml',
        status: 'modified',
        changes: 2,
        patch: `@@ -1,1 +1,1 @@\n-      - uses: actions/checkout@${old} # v7.1.0\n+      - uses: actions/checkout@${sha} # v7.2.1`,
      }
    : { filename: 'pnpm-lock.yaml', status: 'modified', changes: 1, patch: undefined };

  const main = { object: { sha: old } };
  const request = vi.fn<(body?: object) => object>(() => ({
    data: {
      enablePullRequestAutoMerge: { pullRequest: { autoMergeRequest: { mergeMethod: 'SQUASH' } } },
    },
  }));
  const refs = [pr];
  const calls: string[] = [];
  const api = async (path: string, body?: object) => {
    calls.push(path);
    switch (path) {
      case 'pulls/3':
        return structuredClone(pr);
      case `pulls?state=open&base=main&head=ergofriend:${encodeURIComponent(branch)}&per_page=2`:
        return refs;
      case `commits/${sha}?per_page=100`:
        return { ...commit, files: [file] };
      case 'git/ref/heads/main':
        return main;
      case 'graphql':
        return request(body);
      default:
        throw new Error(path);
    }
  };
  const ref = structuredClone(ci.pull_requests[0]);
  return {
    pr,
    ci,
    main,
    commit,
    file,
    request,
    calls,
    api,
    refs,
    ref,
    run: () => requestAutoMerge(ci, api),
    gate: () => checkAutoMerge(ref, api),
  };
}

it.each([false, true])(
  'requests squash on the exact head without waiting for CI (actions=%s)',
  async (actions) => {
    const { run, request, calls } = setup(actions);
    await run();
    expect(request).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith({
      query: expect.stringContaining('enablePullRequestAutoMerge('),
      variables: { input: { pullRequestId: 'PR_3', expectedHeadOid: sha, mergeMethod: 'SQUASH' } },
    });
    expect(calls).toEqual([
      'pulls/3',
      `commits/${sha}?per_page=100`,
      'git/ref/heads/main',
      'pulls/3',
      'graphql',
    ]);
  },
);

it('resolves a single matching PR if requested arrives before the association', async () => {
  const { run, ci, request } = setup();
  ci.pull_requests = [];
  await run();
  expect(request).toHaveBeenCalledOnce();
});

it('rejects ambiguous branch matches', async () => {
  const { run, ci, request, refs, pr } = setup();
  ci.pull_requests = [];
  refs.push(pr);
  await run();
  expect(request).not.toHaveBeenCalled();
});

it('does not attempt an immediate merge when the gate already passed', async () => {
  const { pr, run, request } = setup();
  pr.mergeable_state = 'clean';
  await expect(run()).resolves.toContain('Already mergeable');
  expect(request).not.toHaveBeenCalled();
});

it('does not write if the PR changes before the mutation', async () => {
  const { api, ci, pr, request } = setup();
  await requestAutoMerge(ci, async (path, body) => {
    const result = await api(path, body);
    if (path === 'git/ref/heads/main') pr.head.sha = old;
    return result;
  });
  expect(request).not.toHaveBeenCalled();
});

it.each([
  { errors: [{ message: 'auto-merge disabled' }] },
  { data: { enablePullRequestAutoMerge: null } },
])('requires GitHub confirmation %#', async (response) => {
  const { request, run } = setup();
  request.mockReturnValueOnce(response);
  await expect(run()).rejects.toThrow(/did not confirm/);
});

it('rechecks pending requests with read access only and does not enable twice', async () => {
  const { gate, pr, request, run, calls } = setup();
  pr.auto_merge = { merge_method: 'squash' };
  await run();
  await expect(gate()).resolves.toBe('Pending auto-merge verified');
  expect(calls).toContain(`commits/${sha}?per_page=100`);
  pr.auto_merge = null;
  calls.length = 0;
  await expect(gate()).resolves.toBe('No pending auto-merge');
  expect(calls).toEqual(['pulls/3']);
  expect(request).not.toHaveBeenCalled();
});

it('allows CI on a manual major update but blocks a pending request for it', async () => {
  const { gate, pr, commit, request, run } = setup();
  commit.commit.message = trailer(dependency('foo', 'minor'), dependency('bar', 'major'));
  await run();
  await gate();
  pr.auto_merge = { merge_method: 'squash' };
  await expect(gate()).rejects.toThrow(/manual review/);
  expect(request).not.toHaveBeenCalled();
});

it('stops if GitHub omits the reservation state', async () => {
  const { gate, run, pr, request } = setup();
  pr.auto_merge = undefined;
  await expect(gate()).rejects.toThrow(/status/);
  await expect(run()).rejects.toThrow(/status/);
  expect(request).not.toHaveBeenCalled();
});

it.each([
  trailer(dependency('x', 'patch'), '- dependency-name: y'),
  trailer(dependency('x', 'patch').replace('7.2.1', sha)),
  trailer(dependency('x', 'unknown')),
  'Bump patch',
])('rejects ambiguous metadata %#', async (message) => {
  const { commit, request, run } = setup();
  commit.commit.message = message;
  await run();
  expect(request).not.toHaveBeenCalled();
});

type Fixture = ReturnType<typeof setup>;
const rejected: Record<string, (f: Fixture) => void> = {
  impostor: (f) => Object.assign(f.pr.user, { id: 1 }),
  fork: (f) => Object.assign(f.pr.head, { repo: { full_name: 'other/repo' } }),
  'non-main base': (f) => Object.assign(f.pr.base, { ref: 'other' }),
  draft: (f) => Object.assign(f.pr, { draft: true }),
  closed: (f) => Object.assign(f.pr, { state: 'closed' }),
  'multiple commits': (f) => Object.assign(f.pr, { commits: 2 }),
  'missing file': (f) => Object.assign(f.pr, { changed_files: 2 }),
  'wrong head': (f) => Object.assign(f.pr.head, { sha: old }),
  'wrong commit': (f) => Object.assign(f.commit, { sha: old }),
  'multiple parents': (f) => f.commit.parents.push({ sha }),
  'different parent': (f) => Object.assign(f.commit.parents[0], { sha }),
  'untrusted author': (f) => Object.assign(f.commit.author, { id: 1 }),
  unsigned: (f) => Object.assign(f.commit.commit.verification, { verified: false }),
  'unexpected committer': (f) => Object.assign(f.commit.committer, { login: 'other' }),
  'unrelated file': (f) => Object.assign(f.file, { filename: 'other.ts' }),
  'new main': (f) => Object.assign(f.main.object, { sha }),
};
it.each(Object.entries(rejected))(
  'refuses %s both at request and at the CI gate',
  async (_reason, change) => {
    const f = setup();
    change(f);
    await f.run();
    f.pr.auto_merge = { merge_method: 'squash' };
    await expect(f.gate()).rejects.toThrow(/manual review/);
    expect(f.request).not.toHaveBeenCalled();
  },
);

it.each([
  { event: 'push' },
  { workflow_id: 1 },
  { actor: { ...bot, id: 1 } },
  { actor: { ...bot, login: 'other' } },
  { head_repository: { full_name: 'other/repo' } },
  { head_branch: 'malicious' },
  { head_sha: old },
  { path: 'other.yml' },
])('ignores untrusted triggers %#', async (fields) => {
  const { ci, run, calls } = setup();
  Object.assign(ci, fields);
  await run();
  expect(calls).toEqual([]);
});

it.each([
  ['v7.1.0', 'v6.1.0'],
  ['v7.2.1', 'v7.3.0'],
  ['v7.2.1', ''],
  ['+      - uses:', '+      - run:'],
  ['@@', ''],
])('checks every pinned action diff %#', async (from, to) => {
  const { run, file, request } = setup(true);
  file.patch = from === '@@' ? undefined : file.patch?.replace(from, to);
  await run();
  expect(request).not.toHaveBeenCalled();
});
