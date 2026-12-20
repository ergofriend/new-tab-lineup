import { expect, it, vi } from 'vitest';
import { mergeDependabot } from '../dependabot-merge.ts';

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
    mergeable_state: 'clean',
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
    conclusion: 'success',
    status: 'completed',
    pull_requests: [{ number: 3, head: { sha }, base: { ref: 'main' } }],
  };
  const scan = {
    ...ci,
    id: 22,
    workflow_id: 461004236,
    event: 'dynamic',
    path: 'dynamic/github-code-scanning/codeql',
    head_branch: 'refs/pull/3/head',
    pull_requests: [],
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
    : { filename: 'pnpm-lock.yaml', status: 'modified', changes: 1, patch: '' };
  const runs = [ci, scan];
  const jobs = ['actions', 'javascript-typescript'].map((language) => ({
    name: `Dependency CodeQL (${language})`,
    run_id: ci.id,
    head_sha: sha,
    status: 'completed',
    conclusion: 'success',
  }));
  const merge = vi.fn<(body?: object) => { merged: boolean }>(() => ({ merged: true }));
  const main = { object: { sha: old } };
  const api = async (path: string, body?: object) => {
    switch (path) {
      case 'git/ref/heads/main':
        return main;
      case 'actions/runs/21/jobs?filter=latest&per_page=100':
        return { total_count: jobs.length, jobs };
      case 'pulls/3':
        return structuredClone(pr);
      case 'pulls/3/commits':
        return [commit];
      case 'pulls/3/files?per_page=100':
        return [file];
      case `actions/runs?head_sha=${sha}&per_page=100`:
        return { total_count: runs.length, workflow_runs: structuredClone(runs) };
      case 'pulls/3/merge':
        return merge(body);
      default:
        throw new Error(path);
    }
  };
  const sleep = vi.fn<() => Promise<void>>(async () => {});
  const run = () => mergeDependabot(ci, api, sleep);
  return { run, sleep, pr, ci, scan, commit, file, runs, merge, jobs, main };
}

it.each([false, true])(
  'merges only the checked SHA when CodeQL finished first (actions=%s)',
  async (actions) => {
    const { run, merge, sleep } = setup(actions);
    await run();
    expect(merge).toHaveBeenCalledOnce();
    expect(merge).toHaveBeenCalledWith({ sha, merge_method: 'squash' });
    expect(sleep).not.toHaveBeenCalled();
  },
);

it('requires both CI scans when default setup omitted a lockfile PR', async () => {
  const { run, runs, merge, sleep } = setup();
  runs.pop();
  await run();
  expect(merge).toHaveBeenCalledOnce();
  expect(sleep).not.toHaveBeenCalled();
});

it('waits for the matching CodeQL run after CI', async () => {
  const { run, merge, sleep, scan } = setup();
  scan.status = 'in_progress';
  sleep.mockImplementationOnce(async () => {
    scan.status = 'completed';
  });
  await run();
  expect(sleep).toHaveBeenCalledOnce();
  expect(merge).toHaveBeenCalledOnce();
});

it.each([
  trailer(dependency('x', 'minor'), dependency('y', 'major')),
  trailer(dependency('x', 'patch'), '- dependency-name: y'),
  trailer(dependency('x', 'patch').replace('7.2.1', sha)),
  trailer(dependency('x', 'unknown')),
  'Bump patch',
])('leaves ambiguous or major updates for manual review %#', async (message) => {
  const { run, merge, commit } = setup();
  commit.commit.message = message;
  await run();
  expect(merge).not.toHaveBeenCalled();
});

it.each([
  (f: ReturnType<typeof setup>) => {
    f.pr.user.id = 1;
  },
  (f) => {
    f.pr.head.repo = { full_name: 'other/repo' };
  },
  (f) => {
    f.pr.base.ref = 'other';
  },
  (f) => {
    f.pr.commits = 2;
  },
  (f) => {
    f.commit.author.id = 2;
  },
  (f) => {
    f.commit.commit.verification.verified = false;
  },
  (f) => {
    f.commit.committer.login = 'other';
  },
  (f) => {
    f.ci.actor.id = 2;
  },
  (f) => {
    f.ci.event = 'push';
  },
  (f) => {
    f.ci.workflow_id = 10;
  },
  (f) => {
    f.ci.conclusion = 'failure';
  },
  (f) => {
    f.ci.pull_requests[0].head.sha = old;
  },
  (f) => {
    f.commit.parents[0].sha = 'c'.repeat(40);
  },
  (f) => {
    f.runs.push({ ...f.ci, id: 31, status: 'in_progress' });
  },
  (f) => {
    f.jobs[0].head_sha = old;
  },
  (f) => {
    f.jobs[0].run_id = 55;
  },
  (f) => {
    f.jobs[1].conclusion = 'skipped';
  },
  (f) => {
    f.jobs[0].conclusion = 'failure';
  },
  (f) => {
    f.jobs.pop();
  },
  (f) => {
    f.jobs[1].name = f.jobs[0].name;
  },
  (f) => {
    f.scan.conclusion = 'failure';
  },
  (f) => {
    f.file.filename = 'other.ts';
  },
  (f) => {
    f.pr.mergeable_state = 'blocked';
  },
  (f) => {
    f.main.object.sha = 'd'.repeat(40);
  },
  (f) => {
    f.scan.status = 'queued';
    f.sleep.mockImplementationOnce(async () => {
      f.pr.head.sha = old;
      f.scan.status = 'completed';
    });
  },
] satisfies ((f: ReturnType<typeof setup>) => void)[])(
  'rejects untrusted, stale or failed updates %#',
  async (change) => {
    const f = setup();
    change(f);
    await f.run();
    expect(f.merge).not.toHaveBeenCalled();
  },
);

it.each([
  ['v7.1.0', 'v6.1.0'],
  ['v7.2.1', 'v7.3.0'],
  ['v7.2.1', ''],
  ['+      - uses:', '+      - run:'],
])('checks every pinned action diff %#', async (from, to) => {
  const { run, file, merge } = setup(true);
  file.patch = file.patch.replace(from, to);
  await run();
  expect(merge).not.toHaveBeenCalled();
});
