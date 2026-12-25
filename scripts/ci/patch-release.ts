import { appendFileSync, readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const repo = 'ergofriend/new-tab-lineup';
const shaPattern = /^[0-9a-f]{40}$/;
const candidatePattern = /^release-check-[1-9]\d*-[1-9]\d*$/;
const absent = '0'.repeat(40);
const versionPattern = /^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/;
const actionsBotId = 41898282;

async function github(path: string, body?: object) {
  const endpoint = path === 'graphql' ? path : `repos/${repo}/${path}`;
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
  if (response.status === 404 && !body && path.startsWith('git/ref/tags/')) return null;
  if (!response.ok) throw new Error(`GitHub ${path} returned HTTP ${response.status}`);
  const data = await response.json();
  if (data.errors) {
    const message = data.errors[0]?.message;
    const detail =
      typeof message === 'string'
        ? message.replace(/\s+/g, ' ').slice(0, 500)
        : 'Check branch rules and ref targets.';
    throw new Error(`GitHub rejected the release update. ${detail}`);
  }
  return data;
}

function runMatches(
  run: Record<string, unknown>,
  id: number,
  file: string,
  sha: string,
  ref: string,
) {
  return (
    run.id === id &&
    run.path === `.github/workflows/${file}.yml` &&
    run.head_sha === sha &&
    run.head_branch === ref &&
    run.event === 'workflow_dispatch'
  );
}

export async function verifyCI(env = process.env, api = github) {
  const { GITHUB_SHA: sha, PUBLISH_CI_RUN: id, GITHUB_REF: ref } = env;
  if (
    env.GITHUB_REPOSITORY !== repo ||
    env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
    !sha ||
    !shaPattern.test(sha) ||
    !ref?.startsWith('refs/tags/v') ||
    !id ||
    !/^[1-9]\d*$/.test(id) ||
    !Number.isSafeInteger(Number(id))
  ) {
    throw new Error('Manual publication requires a version tag and a CI run ID.');
  }
  const run = await api(`actions/runs/${id}`);
  if (
    (run.head_branch !== 'main' && !candidatePattern.test(run.head_branch)) ||
    !runMatches(run, Number(id), 'ci', sha, run.head_branch) ||
    run.status !== 'completed' ||
    run.conclusion !== 'success' ||
    (await api('git/ref/heads/main')).object.sha !== sha
  ) {
    throw new Error('Expected successful CI on the current main commit.');
  }
}

function candidateBranch(env: NodeJS.ProcessEnv) {
  const branch = `release-check-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`;
  if (!candidatePattern.test(branch) || !env.REPOSITORY_NODE_ID)
    throw new Error('Invalid release run identity.');
  return branch;
}

// GitHub checks all old OIDs and applies the entire transaction or none of it.
async function updateRefs(
  env: NodeJS.ProcessEnv,
  api: typeof github,
  refUpdates: { name: string; beforeOid: string; afterOid: string }[],
) {
  const result = await api('graphql', {
    query: 'mutation($input:UpdateRefsInput!){updateRefs(input:$input){clientMutationId}}',
    variables: { input: { repositoryId: env.REPOSITORY_NODE_ID, refUpdates } },
  });
  if (!result.data?.updateRefs) throw new Error('Release refs were not updated.');
}

export async function cleanupCandidate(env = process.env, api = github) {
  const sha = env.CANDIDATE_SHA;
  if (!sha || !shaPattern.test(sha) || sha === absent) throw new Error('Invalid candidate SHA.');
  await updateRefs(env, api, [
    { name: `refs/heads/${candidateBranch(env)}`, beforeOid: sha, afterOid: absent },
  ]);
}

// A dispatched workflow's check runs do not satisfy branch rules. CI posts a commit
// status after its gate passes. Only accept the latest one from this exact attempt.
async function requireCandidateStatus(
  api: typeof github,
  sha: string,
  ci: { id: number; run_attempt: number },
) {
  const statuses = await api(`commits/${sha}/statuses?per_page=100`);
  const gate = statuses.find((status: { context: string }) => status.context === 'CI gate');
  const url = `https://github.com/${repo}/actions/runs/${ci.id}/attempts/${ci.run_attempt}`;
  if (
    !Number.isSafeInteger(ci.run_attempt) ||
    ci.run_attempt < 1 ||
    gate?.state !== 'success' ||
    gate.creator?.id !== actionsBotId ||
    gate.target_url !== url
  ) {
    throw new Error(`Missing successful CI gate commit status for ${sha} from ${url}.`);
  }
}

export async function patchRelease(
  env = process.env,
  api = github,
  pause: (milliseconds: number) => Promise<void> = delay,
  manifest = readFileSync('package.json', 'utf8'),
  output = (line: string) => appendFileSync(env.GITHUB_OUTPUT!, line + '\n'),
) {
  const { NEXT_VERSION: version, GITHUB_SHA: head } = env;
  if (
    env.GITHUB_REPOSITORY !== repo ||
    env.GITHUB_REF !== 'refs/heads/main' ||
    env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
    !head ||
    !shaPattern.test(head) ||
    !version ||
    !versionPattern.test(version) ||
    version.split('.').some((x) => Number(x) > 65535)
  ) {
    throw new Error('Run Patch release on upstream main with a valid X.Y.Z version.');
  }
  const tag = `v${version}`;
  const checkHead = async (sha: string) => {
    if ((await api('git/ref/heads/main')).object.sha !== sha)
      throw new Error('main moved. Start a fresh run.');
  };
  await checkHead(head);
  const latest = (await api('releases/latest')).tag_name;
  const [major, minor, patch] = version.split('.');
  const prior = `${major}.${minor}.${Number(patch) - 1}`;
  if (latest !== `v${prior}`)
    throw new Error('Choose the patch immediately after the latest stable release.');
  const pkg: unknown = JSON.parse(manifest);
  if (!pkg || typeof pkg !== 'object' || !('version' in pkg))
    throw new Error('Missing package version.');
  const existing = await api(`git/ref/tags/${tag}`);
  const prepareTarget = async () => {
    if (pkg.version === version && (!existing || existing.object.sha === head)) {
      return { branch: 'main', sha: head };
    }
    if (pkg.version !== prior || existing)
      throw new Error('package.json or an existing tag conflicts with the requested release.');

    const branch = candidateBranch(env);
    await updateRefs(env, api, [
      { name: `refs/heads/${branch}`, beforeOid: absent, afterOid: head },
    ]);
    output(`candidate_sha=${head}`);
    const contents = Buffer.from(JSON.stringify({ ...pkg, version }, null, 2) + '\n').toString(
      'base64',
    );
    const result = await api('graphql', {
      query:
        'mutation($input:CreateCommitOnBranchInput!){createCommitOnBranch(input:$input){commit{oid}}}',
      variables: {
        input: {
          branch: { repositoryNameWithOwner: repo, branchName: branch },
          expectedHeadOid: head,
          message: { headline: `chore: release ${tag}` },
          fileChanges: { additions: [{ path: 'package.json', contents }] },
        },
      },
    });
    const sha: unknown = result.data.createCommitOnBranch.commit.oid;
    if (typeof sha !== 'string' || !shaPattern.test(sha) || sha === head || sha === absent)
      throw new Error('Invalid release commit.');
    output(`candidate_sha=${sha}`);
    return { branch, sha };
  };
  const { branch, sha } = await prepareTarget();

  // GITHUB_TOKEN pushes do not trigger downstream runs. Follow only the IDs returned by dispatch.
  async function dispatch(file: string, ref: string, inputs: Record<string, string>) {
    const { workflow_run_id: id } = await api(`actions/workflows/${file}.yml/dispatches`, {
      ref,
      inputs,
    });
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Missing workflow run ID.');
    console.log(`${file}: https://github.com/${repo}/actions/runs/${id}`);
    for (let attempt = 0; attempt < 120; attempt++) {
      // oxlint-disable-next-line no-await-in-loop -- Space out requests until the child run finishes.
      await pause(10000);
      // oxlint-disable-next-line no-await-in-loop -- Each poll decides whether another is needed.
      const run = await api(`actions/runs/${id}`);
      if (!runMatches(run, id, file, sha, ref)) throw new Error(`Unexpected ${file} run.`);
      if (run.status !== 'completed') continue;
      if (run.conclusion !== 'success') throw new Error(`${file} did not succeed.`);
      return run;
    }
    throw new Error(`Timed out waiting for ${file}. Check the linked run before retrying.`);
  }

  const ci = await dispatch('ci', branch, {});
  if (branch !== 'main') {
    await requireCandidateStatus(api, sha, ci);
    await updateRefs(env, api, [
      { name: 'refs/heads/main', beforeOid: head, afterOid: sha },
      { name: `refs/heads/${branch}`, beforeOid: sha, afterOid: absent },
      { name: `refs/tags/${tag}`, beforeOid: absent, afterOid: sha },
    ]);
    output('promoted=true');
  }
  await checkHead(sha);
  if (branch === 'main' && !existing) await api('git/refs', { ref: `refs/tags/${tag}`, sha });
  const checkTag = async () => {
    if ((await api(`git/ref/tags/${tag}`))?.object.sha !== sha)
      throw new Error('Unexpected tag target.');
  };
  await checkTag();
  await dispatch('release', tag, { publish_ci_run: String(ci.id) });
  await checkTag();
  const release = await api(`releases/tags/${tag}`);
  if (
    release.tag_name !== tag ||
    release.draft !== false ||
    release.prerelease !== false ||
    !release.published_at
  ) {
    throw new Error('Stable release missing.');
  }
  console.log(`Published https://github.com/${repo}/releases/tag/${tag}`);
}

if (import.meta.main) {
  if (!process.env.GH_TOKEN) throw new Error('Missing GitHub token.');
  if (process.argv[2] === '--verify-ci') await verifyCI();
  else if (process.argv[2] === '--cleanup') await cleanupCandidate();
  else if (process.argv.length === 2) await patchRelease();
  else throw new Error('Unknown option.');
}
