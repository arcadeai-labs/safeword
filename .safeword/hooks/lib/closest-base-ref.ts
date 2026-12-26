import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync as patchStat } from 'node:fs';
import reviewPath from 'node:path';

const DEFAULT_BASE_REFS = [
  'refs/remotes/origin/HEAD',
  'refs/remotes/origin/main',
  'refs/remotes/origin/master',
  'refs/heads/main',
  'refs/heads/master',
] as const;

type BaseResolution =
  { state: 'found'; sha: string } | { state: 'missing-ref' } | { state: 'missing-merge-base' };

function git(projectDirectory: string, args: string[]): string | undefined {
  const result = spawnSync('git', ['-C', projectDirectory, ...args], { encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : undefined;
}

/** Match the diff inspected by audit-scope.sh, both at invocation and at closure. */
export function auditBase(root: string, head: string): string | undefined {
  const configured = process.env.SAFEWORD_AUDIT_BASE_REF;
  const commit = (ref: string) =>
    git(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`]);
  let tip = configured ? commit(configured) : commit('origin/HEAD');
  if (!configured && !tip) {
    const main = commit('origin/main') ?? commit('main');
    const master = commit('origin/master') ?? commit('master');
    if (main && master && main !== master) return;
    tip = main ?? master;
  }
  if (!tip) return;
  const base = git(root, ['merge-base', tip, head]);
  return base === head && !configured ? undefined : base;
}

/** Select the nearest divergence point, trusting local default-branch refs as Git does. */
export function closestDefaultMergeBase(projectDirectory: string): BaseResolution {
  let foundRef = false;
  let closest: { sha: string; distance: number } | undefined;

  for (const ref of DEFAULT_BASE_REFS) {
    if (!git(projectDirectory, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])) continue;
    foundRef = true;
    const sha = git(projectDirectory, ['merge-base', 'HEAD', ref]);
    if (!sha) continue;
    const count = git(projectDirectory, ['rev-list', '--count', `${sha}..HEAD`]);
    if (!count) continue;
    const distance = Number(count);
    if (!Number.isSafeInteger(distance)) continue;
    if (closest === undefined || distance < closest.distance) closest = { sha, distance };
  }

  if (closest !== undefined) return { state: 'found', sha: closest.sha };
  return { state: foundRef ? 'missing-merge-base' : 'missing-ref' };
}

/** Newest first, so a review search can stop at the first change to the work. */
export function deliveryRevisions(root: string, base: string, head: string): string[] {
  const history = git(root, ['rev-list', '--first-parent', '--ancestry-path', `${base}..${head}`]);
  return history ? history.split('\n') : [];
}

// Re-reviews can preserve the first patch by labeling the next one. Only
// consider the review's own targets. The caller still checks the full diff.
export function ticketReviewPatch(root: string, ticket: string, targets: Iterable<string>) {
  const [id] = reviewPath.basename(ticket).split('-', 1);
  const directory = reviewPath.resolve(root, '.safeword', 'state', 'reviews');
  for (const target of targets) {
    const file = reviewPath.resolve(root, target);
    const { dir, name, ext } = reviewPath.parse(file);
    if (dir !== directory || ext !== '.diff' || name.split('-', 1)[0] !== id) continue;
    if (existsSync(file) && patchStat(file).isFile()) return file;
  }
  return undefined;
}
