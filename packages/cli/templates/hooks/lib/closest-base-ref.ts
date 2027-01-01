import { spawnSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import nodePath from 'node:path';

import { gitWorkspaceMatch } from './project-directory.js';

interface Target {
  ref: string;
  tip: string;
}

type Unavailable = { state: 'missing-ref' | 'missing-merge-base'; reason: string };
type BaseResolution =
  ({ state: 'found'; sha: string } & Target) | Unavailable | { state: 'unborn' };
type Git = (...args: string[]) => string | undefined;

function missing(reason: string): Unavailable {
  return { state: 'missing-ref', reason };
}

function pullRequestTarget(git: Git): Target | Unavailable | undefined {
  const {
    GITHUB_ACTIONS,
    GITHUB_BASE_REF: branch,
    GITHUB_EVENT_PATH: event,
    GITHUB_WORKSPACE: workspace,
    GITHUB_SHA: revision,
    GITHUB_REPOSITORY: repository,
  } = process.env;
  if (GITHUB_ACTIONS !== 'true' || !branch || !workspace) return undefined;
  const match = gitWorkspaceMatch(git, workspace, revision);
  if (match === 'unknown')
    return missing(
      `Unable to identify the pull request checkout for ${branch}. Use the workspace root or check out the event revision in the subdirectory`,
    );
  if (match === 'different') return undefined;
  try {
    if (!event || !repository) return missing('Restore the pull request event for ' + branch);
    const payload = JSON.parse(readFileSync(event, 'utf8'));
    const base = payload?.pull_request?.base;
    if (
      base?.repo?.full_name === repository &&
      base.ref === branch &&
      typeof base.sha === 'string' &&
      /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(base.sha)
    )
      return { ref: repository + '/' + branch, tip: base.sha };
  } catch {
    return missing('Unable to read the pull request target. Restore the workflow event and retry');
  }
  return missing('Check the pull request target for ' + branch);
}

function remoteNames(configured: string, tips: Map<string, string>): Set<string> {
  const names = new Set(configured.split('\n').filter(Boolean));
  for (const ref of tips.keys()) {
    const name = /^refs\/remotes\/([^/]+)\//u.exec(ref)?.[1];
    if (name) names.add(name);
  }
  return names;
}

function branchTarget(git: Git, discovery: boolean): Target | Unavailable | { state: 'unborn' } {
  const refs = git(
    'for-each-ref',
    '--format=%(refname) %(objectname)',
    'refs/heads/',
    'refs/remotes/',
  );
  const remotes = git('remote');
  if (refs === undefined || remotes === undefined)
    return missing('Unable to list Git refs or remotes');
  const tips = new Map<string, string>();
  for (const line of refs.split('\n')) {
    const [ref, tip] = line.split(' ');
    if (ref && tip) tips.set(ref, tip);
  }
  const names = remoteNames(remotes, tips);
  const remote = names.has('upstream') ? 'upstream' : [...names][0];
  if (names.size > 1 && remote !== 'upstream')
    return missing('Ambiguous Git remotes. Identify the target remote as upstream');
  const currentRef = git('symbolic-ref', '-q', 'HEAD');
  const branch = currentRef?.replace(/^refs\/heads\//u, '');
  const configured =
    branch && git('config', '--local', '--get', 'branch.' + branch + '.gh-merge-base');
  if (
    !remote &&
    !configured &&
    tips.size === 0 &&
    branch &&
    git('rev-list', '--all', '--count') === '0'
  )
    return { state: 'unborn' };

  const prefix = remote ? 'refs/remotes/' + remote + '/' : 'refs/heads/';
  const head = configured
    ? prefix + configured
    : remote && git('symbolic-ref', '-q', prefix + 'HEAD');
  const candidates = head
    ? [head]
    : [prefix + 'main', prefix + 'master'].filter(ref => tips.has(ref));
  if (candidates.length > 1)
    return missing(
      'Ambiguous Git defaults. Select the default branch for ' + (remote ?? 'this checkout'),
    );
  const ref = candidates[0];
  const tip = ref && tips.get(ref);
  if (!ref || !tip || !ref.startsWith(prefix))
    return missing(
      'Fetch ' + (ref ?? remote ?? 'the default branch') + ' and verify its default branch',
    );
  // Ticket discovery on a local-only default can still identify working-tree edits.
  if (!remote && !discovery && (!currentRef || ref === currentRef))
    return missing(
      'A detached checkout or local default cannot establish its own history. Fetch the remote default branch',
    );
  return { ref, tip };
}

/** Resolve one target before computing ancestry. Never rank bases by proximity to HEAD. */
export function resolveReviewBase(
  projectDirectory: string,
  options: {
    environment?: NodeJS.ProcessEnv;
    ticketDiscovery?: boolean;
  } = {},
): BaseResolution {
  const git: Git = (...args) => {
    const result = spawnSync('git', ['-C', projectDirectory, ...args], {
      encoding: 'utf8',
      env: options.environment,
      timeout: 5000,
    });
    return result.status === 0 ? result.stdout.trim() : undefined;
  };
  const shallow = git('rev-parse', '--is-shallow-repository');
  if (shallow !== 'false')
    return missing(
      shallow === 'true'
        ? 'Fetch the complete history of this shallow checkout'
        : 'Unable to verify Git history in this checkout',
    );
  const target = pullRequestTarget(git) ?? branchTarget(git, options.ticketDiscovery === true);
  if ('state' in target) return target;
  const sha = git('merge-base', '--all', 'HEAD', target.tip);
  if (!sha || sha.includes('\n')) {
    const issue = sha
      ? ' has multiple merge bases with HEAD'
      : ' shares no history with HEAD or is unavailable';
    return {
      state: 'missing-merge-base',
      reason:
        target.ref +
        issue +
        '. Fetch the branch this work started from and its history, or use the matching checkout',
    };
  }
  return { state: 'found', ...target, sha };
}

export function reviewBaseIdentity(base: BaseResolution): string | undefined {
  if (base.state === 'unborn') return 'unborn';
  return base.state === 'found' ? JSON.stringify([base.ref, base.tip, base.sha]) : undefined;
}

// Packet capture must stay on the index. Comparing dirty files against the
// working tree can run a repository's clean filters even with --name-only.
export function reviewDeletions(
  root: string,
  base: string,
  view: 'index' | 'worktree',
  environment?: NodeJS.ProcessEnv,
) {
  const result = spawnSync(
    'git',
    [
      '-C',
      root,
      'diff-index',
      ...(view === 'index' ? ['--cached'] : []),
      '--relative',
      '--no-renames',
      '--diff-filter=D',
      '--name-only',
      '-z',
      base,
      '--',
    ],
    { encoding: 'utf8', env: environment, timeout: 5000 },
  );
  if (result.status !== 0 || result.error) return undefined;
  return new Set(result.stdout.split('\0').filter(Boolean));
}

// A tracked file can disappear while its old name still resolves to a directory
// or to a replacement whose spelling differs only by case. Keep symlinks visible
// so the packet's regular-file check can reject them.
export function reviewFileStat(root: string, source: string) {
  try {
    const stat = lstatSync(source, { throwIfNoEntry: false });
    if (!stat || stat.isDirectory()) return undefined;
    if (!stat.isFile()) return stat;
    const actual = nodePath.relative(realpathSync.native(root), realpathSync.native(source));
    const requested = nodePath.relative(root, source);
    if (actual !== requested && actual.toLowerCase() === requested.toLowerCase()) return undefined;
    return stat;
  } catch (error) {
    // Bun reports ENOTDIR when a file has replaced an ancestor directory.
    if ((error as NodeJS.ErrnoException).code === 'ENOTDIR') return undefined;
    throw error;
  }
}
