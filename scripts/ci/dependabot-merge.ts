import { readFileSync } from 'node:fs';

const repo = 'ergofriend/new-tab-lineup';
const dependabotBranch = /^dependabot\/(npm_and_yarn|github_actions)\//;
const shaPattern = /^[a-f0-9]{40}$/;
const version = /^\d{1,8}\.\d{1,8}\.\d{1,8}$/;

type User = { id: number; login: string };
type Ref = { number: number; head: { sha: string; ref: string }; base: { ref: string } };
type Run = {
  event: string;
  path: string;
  workflow_id: number;
  actor: User;
  head_repository: { full_name: string };
  head_branch: string;
  head_sha: string;
  pull_requests: Ref[];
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
  const endpoint = body ? 'graphql' : `repos/${repo}/${path}`;
  const response = await fetch(`https://api.github.com/${endpoint}`, {
    method: body ? 'POST' : 'GET',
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

type API = typeof github;
type Pull = Ref & {
  user: User;
  state: string;
  draft?: boolean;
  head: { repo: { full_name: string } };
  base: { repo: { full_name: string }; sha: string };
  commits: number;
  changed_files: number;
};

function eligible(pr: Pull, ref: Ref) {
  return (
    pr.number === ref.number &&
    bot(pr.user) &&
    pr.state === 'open' &&
    pr.draft === false &&
    pr.head.repo?.full_name === repo &&
    pr.base.repo?.full_name === repo &&
    pr.head.sha === ref.head.sha &&
    pr.head.ref === ref.head.ref &&
    pr.base.ref === 'main' &&
    dependabotBranch.test(pr.head.ref) &&
    pr.commits === 1 &&
    shaPattern.test(pr.base.sha)
  );
}

// Bind the signature and the complete file list to the exact revision under review.
async function allowed(pr: Pull, ref: Ref, api: API) {
  if (!eligible(pr, ref)) return false;
  const head = await api(`commits/${ref.head.sha}?per_page=100`);
  if (
    head.sha !== ref.head.sha ||
    head.parents?.length !== 1 ||
    head.parents[0].sha !== pr.base.sha ||
    !bot(head.author) ||
    head.committer?.id !== 19864447 ||
    head.committer.login !== 'web-flow' ||
    head.commit.verification?.verified !== true
  )
    return false;
  const updates = dependencies(head.commit.message);
  const files = head.files;
  return (
    updates !== null &&
    Array.isArray(files) &&
    files.length > 0 &&
    files.length <= 100 &&
    files.length === pr.changed_files &&
    safeFiles(files, updates, pr.head.ref.startsWith('dependabot/github_actions/')) &&
    (await api('git/ref/heads/main')).object?.sha === pr.base.sha
  );
}

async function current(ref: Ref, api: API) {
  if (
    !Number.isSafeInteger(ref.number) ||
    ref.number < 1 ||
    ref.base.ref !== 'main' ||
    !shaPattern.test(ref.head.sha)
  )
    throw new Error('Invalid pull request reference');
  const pr = await api(`pulls/${ref.number}`);
  if (pr.auto_merge === undefined) throw new Error('Unable to determine auto-merge status');
  return pr;
}

// Read-only CI gate: a writer can change the head after auto-merge was enabled.
export async function checkAutoMerge(ref: Ref, api = github) {
  const pr = await current(ref, api);
  if (pr.auto_merge === null) return 'No pending auto-merge';
  if (pr.auto_merge?.merge_method !== 'squash' || !(await allowed(pr, ref, api)))
    throw new Error('Pending auto-merge requires manual review');
  return 'Pending auto-merge verified';
}

export async function requestAutoMerge(run: Run, api = github) {
  const { head_branch: branch, head_sha: sha } = run;
  if (
    run.workflow_id !== 452547681 ||
    run.path !== '.github/workflows/ci.yml' ||
    run.event !== 'pull_request' ||
    run.head_repository?.full_name !== repo ||
    !bot(run.actor) ||
    !shaPattern.test(sha) ||
    !dependabotBranch.test(branch)
  )
    return 'Unrelated workflow';
  // The requested event can arrive before GitHub populates pull_requests.
  const refs: Ref[] = run.pull_requests?.length
    ? run.pull_requests
    : await api(
        `pulls?state=open&base=main&head=ergofriend:${encodeURIComponent(branch)}&per_page=2`,
      );
  if (refs.length !== 1 || refs[0].head.sha !== sha || refs[0].head.ref !== branch)
    return 'No unique matching pull request';
  const ref = refs[0];
  const pr = await current(ref, api);
  if (pr.auto_merge !== null) return 'Already enabled';
  if (!(await allowed(pr, ref, api))) return 'Manual review required';

  const fresh = await current(ref, api);
  // GitHub only offers auto-merge while a requirement is pending. Never fall back to a direct merge.
  if (fresh.mergeable_state === 'clean') return 'Already mergeable; review manually';
  if (
    !eligible(fresh, ref) ||
    fresh.auto_merge !== null ||
    fresh.base.sha !== pr.base.sha ||
    fresh.node_id !== pr.node_id ||
    fresh.changed_files !== pr.changed_files
  )
    return 'Pull request changed';
  const response = await api('graphql', {
    query: `mutation($input:EnablePullRequestAutoMergeInput!) {
      enablePullRequestAutoMerge(input:$input) { pullRequest { autoMergeRequest { mergeMethod } } }
    }`,
    variables: {
      input: { pullRequestId: pr.node_id, expectedHeadOid: sha, mergeMethod: 'SQUASH' },
    },
  });
  if (
    response.errors ||
    response.data?.enablePullRequestAutoMerge?.pullRequest?.autoMergeRequest?.mergeMethod !==
      'SQUASH'
  )
    throw new Error('GitHub did not confirm auto-merge');
  return `Requested auto-merge for #${ref.number}`;
}

if (import.meta.main) {
  const { GITHUB_REPOSITORY, GITHUB_REF, GITHUB_EVENT_NAME, GITHUB_EVENT_PATH } = process.env;
  if (GITHUB_REPOSITORY !== repo || !GITHUB_EVENT_PATH) throw new Error('Unexpected repository');
  const event = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'));
  if (GITHUB_EVENT_NAME === 'pull_request') console.log(await checkAutoMerge(event.pull_request));
  else if (
    GITHUB_EVENT_NAME === 'workflow_run' &&
    GITHUB_REF === 'refs/heads/main' &&
    event.action === 'requested'
  )
    console.log(await requestAutoMerge(event.workflow_run));
  else throw new Error('Unexpected workflow context');
}
