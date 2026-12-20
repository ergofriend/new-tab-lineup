import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const repo = 'ergofriend/new-tab-lineup';
const ci = 452547681;
const codeql = 461004236;
const shaPattern = /^[a-f0-9]{40}$/;
const version = /^\d{1,8}\.\d{1,8}\.\d{1,8}$/;

type User = { id: number; login: string };
type Run = {
  id: number;
  run_attempt: number;
  event: string;
  path: string;
  workflow_id: number;
  conclusion: string | null;
  status: string;
  actor: User;
  head_repository: { full_name: string };
  head_branch: string;
  head_sha: string;
  pull_requests: { number: number; head: { sha: string }; base: { ref: string } }[];
};
type FileDiff = { filename: string; status: string; patch?: string; changes: number };

function bot(user: User) {
  return user?.id === 49699333 && user.login === 'dependabot[bot]';
}

// Only accept the machine-generated trailer of a verified Dependabot commit.
// Reject the whole group if a field is missing or the format changes.
function dependencies(message: string) {
  const parts = message.split('\n---\nupdated-dependencies:\n');
  if (parts.length !== 2) return null;
  const trailer = parts[1].split('\n...\n');
  if (trailer.length !== 2 || !trailer[0].startsWith('- dependency-name: ')) return null;
  const updates = new Map<string, string>();
  for (const entry of trailer[0].split(/\n(?=- )/)) {
    const match =
      /^- dependency-name: ['"]?([@\w./-]+)['"]?\n  dependency-version: (\S+)\n  dependency-type: (?:direct:development|direct:production|indirect)\n  update-type: version-update:semver-(?:patch|minor)(?:\n  dependency-group: [\w-]+)?$/.exec(
        entry,
      );
    if (!match || updates.has(match[1]) || !version.test(match[2])) return null;
    updates.set(match[1], match[2]);
  }
  return updates;
}

function safeFiles(files: FileDiff[], updates: Map<string, string>, actions: boolean) {
  if (!actions)
    return files.every(
      (file) =>
        file.status === 'modified' && ['package.json', 'pnpm-lock.yaml'].includes(file.filename),
    );
  // The signed metadata must agree with every changed SHA pin's version comment.
  const pin =
    /^(\s*(?:- )?uses: ([\w.-]+\/[\w.-]+)(?:\/[\w.-]+)*@)([a-f0-9]{40}) # v(\d+\.\d+\.\d+)$/;
  const found = new Set<string>();
  for (const file of files) {
    if (file.status !== 'modified' || !/^\.github\/workflows\/[\w-]+\.ya?ml$/.test(file.filename))
      return false;
    const lines = file.patch?.split('\n').filter((line) => /^[+-]/.test(line));
    if (!lines?.length || lines.length !== file.changes || lines.length % 2) return false;
    for (let i = 0; i < lines.length; i += 2) {
      const before = pin.exec(lines[i].slice(1));
      const after = pin.exec(lines[i + 1].slice(1));
      if (
        !lines[i].startsWith('-') ||
        !lines[i + 1].startsWith('+') ||
        !before ||
        !after ||
        before[1] !== after[1] ||
        before[3] === after[3] ||
        updates.get(after[2]) !== after[4] ||
        !version.test(before[4])
      )
        return false;
      const [a, b, c] = before[4].split('.').map(Number);
      const [x, y, z] = after[4].split('.').map(Number);
      if (x !== a || y < b || (y === b && z <= c)) return false;
      found.add(after[2]);
    }
  }
  return found.size === updates.size;
}

async function github(path: string, body?: object) {
  const response = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
    method: body ? 'PUT' : 'GET',
    headers: {
      Authorization: `Bearer ${process.env.GH_TOKEN}`,
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2026-03-10',
    },
    body: body && JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`GitHub ${path} returned HTTP ${response.status}`);
  return response.json();
}

function successful(run: Run) {
  return run.status === 'completed' && run.conclusion === 'success';
}

export async function mergeDependabot(
  trigger: Run,
  api = github,
  sleep: (ms: number) => Promise<void> = delay,
) {
  const sha = trigger.head_sha;
  const branch = trigger.head_branch;
  const number = trigger.pull_requests?.[0]?.number;
  function isCI(run: Run) {
    return (
      run.workflow_id === ci &&
      run.event === 'pull_request' &&
      run.path === '.github/workflows/ci.yml' &&
      run.head_repository?.full_name === repo &&
      run.head_branch === branch &&
      run.head_sha === sha &&
      bot(run.actor) &&
      run.pull_requests?.length === 1 &&
      run.pull_requests[0].number === number &&
      run.pull_requests[0].head.sha === sha &&
      run.pull_requests[0].base.ref === 'main'
    );
  }
  if (
    !Number.isSafeInteger(number) ||
    number < 1 ||
    !shaPattern.test(sha) ||
    !/^dependabot\/(npm_and_yarn|github_actions)\//.test(branch) ||
    !isCI(trigger) ||
    !successful(trigger)
  )
    return 'Untrusted or unrelated CI run';

  const path = `pulls/${number}`;
  const current = async () => {
    const pr = await api(path);
    if (
      pr.number === number &&
      bot(pr.user) &&
      pr.state === 'open' &&
      pr.draft === false &&
      pr.head.repo?.full_name === repo &&
      pr.base.repo?.full_name === repo &&
      pr.head.sha === sha &&
      pr.head.ref === branch &&
      pr.base.ref === 'main' &&
      pr.commits === 1
    )
      return pr;
    return null;
  };
  const pr = await current();
  if (!pr) return 'PR is not eligible';
  const commits = await api(path + '/commits');
  const head = commits[0];
  if (
    commits.length !== 1 ||
    head.sha !== sha ||
    head.parents?.length !== 1 ||
    head.parents[0].sha !== pr.base.sha ||
    !bot(head.author) ||
    head.committer?.id !== 19864447 ||
    head.committer.login !== 'web-flow' ||
    head.commit.verification?.verified !== true
  )
    return 'Unverified commit';
  const updates = dependencies(head.commit.message);
  if (!updates) return 'Manual review of update types required';
  const files = await api(path + '/files?per_page=100');
  if (
    !files.length ||
    files.length !== pr.changed_files ||
    !safeFiles(files, updates, branch.startsWith('dependabot/github_actions/'))
  )
    return 'Manual review of changes required';

  // A successful workflow may still contain skipped jobs. Require both in-run scans.
  const jobs = await api(`actions/runs/${trigger.id}/jobs?filter=latest&per_page=100`);
  for (const language of ['actions', 'javascript-typescript']) {
    const found = jobs.jobs.filter(
      (job: { name: string }) => job.name === `Dependency CodeQL (${language})`,
    );
    if (
      jobs.total_count !== jobs.jobs.length ||
      found.length !== 1 ||
      found[0].head_sha !== sha ||
      found[0].run_id !== trigger.id ||
      !successful(found[0])
    )
      return 'Required CodeQL job did not pass';
  }

  // Default setup emits a dynamic run with an empty pull_requests array.
  // Its refs/pull/N/head branch identifies the PR even if CodeQL finishes after CI.
  async function poll(attempt: number): Promise<string> {
    const result = await api(`actions/runs?head_sha=${sha}&per_page=100`);
    const runs: Run[] = result.workflow_runs;
    if (runs.length !== result.total_count) return 'Incomplete check history';
    runs.sort((a, b) => b.id - a.id);
    const latest = runs.find(isCI);
    if (
      !latest ||
      latest.id !== trigger.id ||
      latest.run_attempt !== trigger.run_attempt ||
      !successful(latest)
    )
      return 'CI changed';
    const scan = runs.find(
      (run) =>
        run.workflow_id === codeql &&
        run.event === 'dynamic' &&
        run.path === 'dynamic/github-code-scanning/codeql' &&
        run.head_repository?.full_name === repo &&
        run.head_sha === sha &&
        run.head_branch === `refs/pull/${number}/head`,
    );
    if (!scan || scan.status === 'completed') {
      if (scan && !successful(scan)) return 'CodeQL did not pass';
      const fresh = await current();
      if (!fresh || fresh.base.sha !== pr.base.sha || fresh.mergeable_state !== 'clean')
        return 'PR changed or blocked';
      // The pull request's base SHA can lag behind the live default branch.
      const main = await api('git/ref/heads/main');
      if (main.object?.sha !== head.parents[0].sha) return 'Rebase onto the latest main';
      const response = await api(path + '/merge', { sha, merge_method: 'squash' });
      if (response.merged !== true) throw new Error('GitHub declined the merge');
      return `Merged #${number}`;
    }
    if (attempt >= 40) return 'No completed CodeQL run for this PR. Review manually.';
    await sleep(15000);
    return poll(attempt + 1);
  }
  return poll(0);
}

if (import.meta.main) {
  if (
    process.env.GITHUB_EVENT_NAME !== 'workflow_run' ||
    process.env.GITHUB_REPOSITORY !== repo ||
    process.env.GITHUB_REF !== 'refs/heads/main'
  )
    throw new Error('Unexpected workflow context');
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH!, 'utf8'));
  console.log(await mergeDependabot(event.workflow_run));
}
