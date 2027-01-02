// Safeword: holding a written stamp to its claim at gate time (ticket PB1GMZ).
//
// write-review-stamp.ts refuses to write an independence claim the coordinator
// does not witness. That is not enough on its own: the ledger is a plain text
// file, so a line appended directly never passed through that hook. Requiring
// the line to carry a `review-id` only raises the bar to "any token" —
// `review-id:not-real` parses.
//
// So the gate re-checks the claim against the coordinator before honouring it,
// through the same pure decision core the write path uses. A stamp whose claim
// cannot be witnessed is dropped, and the gate then sees what it should have
// seen all along: no satisfying stamp.
//
// This costs one `review status` call per claimed stamp at a gate boundary, and
// only for stamps that claim a coordinator verdict — self-review stamps and
// skips never reach the coordinator at all.

import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { createReviewReceiptReader } from './read-receipt.js';
import {
  claimFromScope,
  claimsCoordinatorVerdict,
  receiptGateVerdict,
  type StampClaim,
} from './review-receipt.js';
import type { GateVerdict, ReviewStamp } from './review-ledger.js';
import { resolveNamespaceRoot } from './namespace-root.js';
import {
  auditBase,
  closestDefaultMergeBase,
  deliveryRevisions,
  ticketReviewPatch,
} from './closest-base-ref.js';
import { beforePlanReconciliation } from './impl-plan.js';
import { executionPlanWithoutProgress, sameTicketExceptWorkLog } from './markdown-structure.js';

function runGit(projectDirectory: string, args: string[]): string | undefined {
  const result = spawnSync('git', ['-C', projectDirectory, ...args], { encoding: 'utf8' });
  return result.status === 0 ? result.stdout : undefined;
}

function addPaths(paths: Set<string>, output: string | undefined): boolean {
  if (output === undefined) return false;
  for (const path of output.split('\0')) if (path !== '') paths.add(path);
  return true;
}

const EXEMPT_ATTRIBUTES = ['linguist-generated', 'linguist-vendored'] as const;
// check-attr reports `path attr` as "set" and `path attr=true` as "true".
const ENABLED = new Set(['set', 'true']);

const NULL_FILE = process.platform === 'win32' ? 'NUL' : '/dev/null';

/** A Git environment that ignores system and global configuration and attributes. */
function isolatedGitEnvironment(): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH,
    ...(process.platform === 'win32' && { SystemRoot: process.env.SystemRoot }),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_ATTR_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: NULL_FILE,
  };
}

/**
 * The files whose `check-attr -z` records (path, attribute, value) carry an
 * enabled exemption. A malformed response exempts nothing.
 */
function enabledFiles(stdout: string, byRepoPath: ReadonlyMap<string, string>): Set<string> {
  const exempt = new Set<string>();
  const fields = stdout.split('\0');
  if (fields.pop() !== '' || fields.length % 3 !== 0) return exempt;
  for (let offset = 0; offset < fields.length; offset += 3) {
    const file = byRepoPath.get(fields[offset] ?? '');
    if (file !== undefined && ENABLED.has(fields[offset + 2] ?? '')) exempt.add(file);
  }
  return exempt;
}

/**
 * The work files the merge base marks generated or vendored (issue #5870).
 *
 * Attributes come from the base commit's own `.gitattributes`, read through an
 * empty scratch repository so neither system, global, nor the project's
 * `info/attributes` can apply: a branch cannot exempt its own files. Any Git
 * failure exempts nothing, which keeps the coverage requirement fail-closed.
 * That includes Git older than 2.40 (`check-attr --source`) or 2.31
 * (`rev-parse --path-format`): there, every changed file must still be reviewed.
 */
function baseExemptFiles(projectDirectory: string, base: string, files: string[]): Set<string> {
  const exempt = new Set<string>();
  if (files.length === 0) return exempt;
  const prefix = runGit(projectDirectory, ['rev-parse', '--show-prefix'])?.trim();
  const objects = runGit(projectDirectory, [
    'rev-parse',
    '--path-format=absolute',
    '--git-path',
    'objects',
  ])?.trim();
  if (prefix === undefined || !objects) return exempt;

  const scratch = mkdtempSync(nodePath.join(tmpdir(), 'safeword-stamp-attr-'));
  try {
    const env = isolatedGitEnvironment();
    const bare = nodePath.join(scratch, 'bare');
    const template = nodePath.join(scratch, 'template');
    mkdirSync(template);
    if (
      spawnSync('git', ['init', '--bare', '-q', `--template=${template}`, bare], { env }).status !==
      0
    )
      return exempt;
    const byRepoPath = new Map(files.map(file => [`${prefix}${file}`, file] as const));
    const result = spawnSync(
      'git',
      [
        '--git-dir',
        bare,
        '-c',
        `core.attributesFile=${NULL_FILE}`,
        'check-attr',
        `--source=${base}`,
        '-z',
        '--stdin',
        ...EXEMPT_ATTRIBUTES,
      ],
      {
        env: { ...env, GIT_ALTERNATE_OBJECT_DIRECTORIES: objects },
        input: `${[...byRepoPath.keys()].join('\0')}\0`,
        encoding: 'utf8',
        timeout: 5000,
        maxBuffer: 4 * 1024 * 1024,
      },
    );
    if (result.status !== 0 || typeof result.stdout !== 'string') return exempt;
    return enabledFiles(result.stdout, byRepoPath);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function implementationBase(root: string): string | undefined {
  if (process.env.SAFEWORD_AUDIT_BASE_REF) return auditBase(root, 'HEAD');
  const base = closestDefaultMergeBase(root);
  return base.state === 'found' ? base.sha : undefined;
}

/**
 * Current branch plus staged, unstaged, and untracked work, relative to the
 * project directory, less what the merge base marks generated or vendored.
 */
function currentWorkFiles(projectDirectory: string, base: string): string[] {
  const paths = new Set<string>();
  const diff = (...range: string[]): string | undefined =>
    runGit(projectDirectory, ['diff', '--no-renames', '--relative', '--name-only', '-z', ...range]);
  // Staged and unstaged are collected separately: `diff HEAD` alone misses a
  // staged edit whose working-tree copy was restored to HEAD. `--no-renames`
  // keeps both sides of a rename, so moving an authored file into a generated
  // folder still requires review of its removal.
  if (
    !addPaths(paths, diff(`${base}...HEAD`)) ||
    !addPaths(paths, diff('--cached')) ||
    !addPaths(paths, diff()) ||
    !addPaths(paths, runGit(projectDirectory, ['ls-files', '--others', '--exclude-standard', '-z']))
  )
    return [];
  const files = [...paths];
  const exempt = baseExemptFiles(projectDirectory, base, files);
  return files.filter(file => !exempt.has(file));
}

// Check the worktree against the reviewed commit, even if the agent already
// committed its checklist progress, verdict and plan reconciliation.
function matchesReviewedTree(root: string, ticket: string, revision: string): boolean {
  const changed = runGit(root, [
    'diff',
    '--no-renames',
    '--relative',
    '--name-only',
    '-z',
    revision,
    '--',
  ]);
  if (changed === undefined) return false;
  return changed
    .split('\0')
    .filter(Boolean)
    .every(path => {
      const file = nodePath.join(root, path);
      const name = nodePath.basename(file);
      if (
        nodePath.dirname(file) !== ticket ||
        !['impl-plan.md', 'ticket.md', 'execution-plan.md'].includes(name)
      )
        return false;
      const original = runGit(root, ['show', `${revision}:./${path}`]);
      if (original === undefined || !lstatSync(file).isFile()) return false;
      const current = readFileSync(file, 'utf8');
      if (name === 'execution-plan.md')
        return executionPlanWithoutProgress(original) === executionPlanWithoutProgress(current);
      return name === 'ticket.md'
        ? sameTicketExceptWorkLog(original, current)
        : beforePlanReconciliation(current) === original;
    });
}

function matchesSavedPatch(root: string, ticket: string, base: string, saved: Buffer): boolean {
  for (const revision of deliveryRevisions(root, base, 'HEAD')) {
    if (!matchesReviewedTree(root, ticket, revision)) return false;
    const diff = spawnSync('git', ['diff', '--no-ext-diff', '--binary', base, revision, '--'], {
      cwd: root,
    });
    if (diff.status !== 0) return false;
    if (diff.stdout.length > 0 && diff.stdout.equals(saved)) return true;
  }
  return false;
}

function coversImplementationDiff(
  root: string,
  ticket: string,
  base: string | undefined,
  targets: readonly string[],
): boolean {
  try {
    const patch = ticketReviewPatch(root, ticket, targets);
    if (!patch) return false;
    if (runGit(root, ['diff', '--cached', '--quiet', 'HEAD', '--']) !== '') return false;
    if (runGit(root, ['ls-files', '--others', '--exclude-standard', '-z']) !== '') return false;
    return !!base && matchesSavedPatch(root, ticket, base, readFileSync(patch));
  } catch {
    return false;
  }
}

/** Dynamic project facts needed to bind a receipt to the phase's real work. */
export function reviewClaimContext(
  projectDirectory: string,
  ticketDirectory: string,
): Pick<
  StampClaim,
  | 'intakeArtifact'
  | 'implementationFiles'
  | 'missingBase'
  | 'scenarioArtifact'
  | 'coversImplementationDiff'
> {
  const ledgerPath = nodePath.join(ticketDirectory, 'test-definitions.md');
  const scenarioArtifact = (() => {
    if (!existsSync(ledgerPath)) return undefined;
    try {
      const match = readFileSync(ledgerPath, 'utf8').match(
        /^\s*(?:\*\*)?Feature source:(?:\*\*)?\s*`([^`]+)`/imu,
      );
      const declared = match?.[1]?.trim();
      // Older tickets keep the scenario text in the ledger itself.
      if (!declared) return ledgerPath;
      const resolved = nodePath.resolve(projectDirectory, declared);
      const relative = nodePath.relative(projectDirectory, resolved);
      return relative === '' || relative === '..' || relative.startsWith(`..${nodePath.sep}`)
        ? ledgerPath
        : resolved;
    } catch {
      return ledgerPath;
    }
  })();
  const base = implementationBase(projectDirectory);
  return {
    intakeArtifact: existsSync(nodePath.join(ticketDirectory, 'spec.md')) ? 'spec.md' : 'ticket.md',
    ...(base
      ? { implementationFiles: currentWorkFiles(projectDirectory, base) }
      : { missingBase: true }),
    coversImplementationDiff: targets =>
      coversImplementationDiff(projectDirectory, ticketDirectory, base, targets),
    ...(scenarioArtifact !== undefined && { scenarioArtifact }),
  };
}

type ClaimContext = ReturnType<typeof reviewClaimContext>;

/** Whether the cited review witnesses a stamp's claim; claiming no verdict needs no witness. */
function stampVerdict(
  stamp: ReviewStamp,
  projectDirectory: string,
  claimContext: (ticketDirectory: string) => ClaimContext,
  readReceipt: ReturnType<typeof createReviewReceiptReader>,
): GateVerdict {
  if (stamp.skipReason !== undefined || !claimsCoordinatorVerdict(stamp.independence))
    return { ok: true };
  if (stamp.reviewId === undefined) return { ok: false, reason: 'its stamp cites no review' };

  const ticketDirectory = nodePath.join(
    resolveNamespaceRoot(projectDirectory),
    'tickets',
    stamp.scope.slice(0, stamp.scope.indexOf(':')),
  );
  const claim = claimFromScope(stamp.scope, {
    projectDirectory,
    ticketDirectory,
    ...claimContext(ticketDirectory),
    independence: stamp.independence,
    authorAgent: stamp.author,
    reviewerAgent: stamp.reviewer,
  });
  if (claim === undefined) return { ok: false, reason: 'its stamp has an unreadable scope' };

  const receipt = readReceipt(stamp.reviewId);
  if (receipt === undefined)
    return {
      ok: false,
      reason: `review ${stamp.reviewId} could not be read, because the lookup timed out or this checkout has no record of it. Retry; if that fails, run a new review here`,
      namesNextStep: true,
    };
  return receiptGateVerdict(claim, receipt);
}

/**
 * Split a scope's stamps into those that may be trusted and the reason the newest
 * was refused, if it was. A stamp is refused when the cited review does not witness
 * its coordinator claim.
 */
export function checkStamps(
  stamps: readonly ReviewStamp[],
  projectDirectory: string,
  scope: string,
  readReceipt = createReviewReceiptReader(projectDirectory),
): { verified: ReviewStamp[]; newestRejection?: string; rejectionNamesNextStep: boolean } {
  let cached: ClaimContext | undefined;
  const claimContext = (ticketDirectory: string): ClaimContext =>
    (cached ??= reviewClaimContext(projectDirectory, ticketDirectory));
  // Spend the budget newest-first, then restore ledger order for callers.
  const checked = stamps
    .filter(stamp => stamp.scope === scope)
    .reverse()
    .map(stamp => ({
      stamp,
      verdict: stampVerdict(stamp, projectDirectory, claimContext, readReceipt),
    }));
  const verified = checked
    .filter(({ verdict }) => verdict.ok)
    .map(({ stamp }) => stamp)
    .reverse();
  const newest = checked[0]?.verdict;
  if (newest?.ok !== false) return { verified, rejectionNamesNextStep: false };
  return {
    verified,
    newestRejection: newest.reason,
    rejectionNamesNextStep: newest.namesNextStep === true,
  };
}

/** The stamps that may be trusted, in ledger order. */
export function verifiedStamps(...parameters: Parameters<typeof checkStamps>): ReviewStamp[] {
  return checkStamps(...parameters).verified;
}
