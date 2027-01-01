import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { closestDefaultMergeBase } from './closest-base-ref.js';
import { atomicWriteFile } from './jsonl-spool.js';
import { nearestGitTree } from './project-directory.js';
import { isMetaPath } from './quality-state.js';
import {
  gitOutput,
  matchesVerificationTree,
  sourcePaths,
  verificationTree,
} from './test-runner.js';
import { findTsconfigUp, isTypeScriptFile, isVendored } from './typecheck-gate.js';

export interface TypecheckScope {
  files: string[];
  record: string;
}

export function isTypeScriptConfig(file: string): boolean {
  const name = nodePath.basename(file).toLowerCase();
  return name.startsWith('tsconfig.') && name.endsWith('.json');
}

const DEPENDENCY = /^(?:package(?:-lock)?\.json|yarn\.lock|bun\.lockb?|pnpm-lock\.yaml)$/u;

// An already committed fix can precede the ticket-only commit that closes it.
// With no branch divergence, compare against the parent of the last source change.
function comparisonBase(cwd: string, paths: string[]): string | undefined {
  const head = gitOutput(cwd, ['rev-parse', '--verify', 'HEAD']);
  if (!head) return undefined;
  const resolved = closestDefaultMergeBase(cwd);
  if (resolved.state === 'found') {
    if (resolved.sha !== head) return resolved.sha;
    const branch = gitOutput(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
    if (branch && branch !== 'main' && branch !== 'master') return resolved.sha;
  }
  const parents = gitOutput(cwd, ['log', '-1', '--format=%P', 'HEAD', ...paths]);
  if (parents === undefined) throw new Error('Cannot determine the TypeScript comparison commit.');
  return parents.split(' ')[0] || head;
}

// Use the delivery diff, including both sides of renames. A fresh repository
// without a comparison branch still has pending files and a local commit.
export function typecheckScope(cwd: string, tree?: string): TypecheckScope | undefined {
  const record = gitOutput(cwd, [
    'rev-parse',
    '--path-format=absolute',
    '--git-path',
    'safeword-typecheck.json',
  ]);
  if (!record) {
    if (nearestGitTree(cwd)) throw new Error('Cannot read Git state for the TypeScript changes.');
    return undefined;
  }
  const paths = ['--', ...sourcePaths(cwd)];
  const base = comparisonBase(cwd, paths);
  const tracked = base
    ? gitOutput(cwd, [
        'diff',
        '--relative',
        '--no-renames',
        '--name-only',
        '-z',
        base,
        ...(tree ? [tree] : []),
        ...paths,
      ])
    : gitOutput(cwd, ['ls-files', '-z', ...paths]);
  const added = tree
    ? ''
    : gitOutput(cwd, ['ls-files', '--others', '--exclude-standard', '-z', ...paths]);
  if (tracked === undefined || added === undefined)
    throw new Error('Cannot determine which TypeScript files changed.');
  const files = (tracked + added).split('\0').filter(file => {
    if (!file || isVendored(file)) return false;
    const name = nodePath.basename(file);
    return (
      !isMetaPath(file, cwd) &&
      (isTypeScriptFile(file) ||
        isTypeScriptConfig(file) ||
        (DEPENDENCY.test(name) && findTsconfigUp(cwd, file) !== null))
    );
  });
  return files.length ? { files, record } : undefined;
}

// Generated declarations can change outside Git. Only re-read the local
// declarations the compiler actually used, never the full dependency tree.
export type DeclarationProof = [file: string, digest: string];

function declarationsMatch(cwd: string, declarations: DeclarationProof[]): boolean {
  for (const [file, digest] of declarations) {
    const path = nodePath.resolve(cwd, file);
    if (nodePath.relative(cwd, path) !== file || file.startsWith('..') || !isTypeScriptFile(file)) {
      throw new Error('Invalid declaration path in typecheck evidence.');
    }
    // The compiler removes the UTF-8 byte order mark when reading source text.
    const source = readFileSync(path, 'utf8').replace(/^\uFEFF/u, '');
    if (createHash('sha256').update(source).digest('hex') !== digest) return false;
  }
  return true;
}

// Clear the previous pass before a failed or interrupted run can leave it behind.
export function invalidateTypecheck(scope: TypecheckScope): void {
  atomicWriteFile(scope.record, JSON.stringify({ files: scope.files }));
}

export function recordTypecheckPass(
  scope: TypecheckScope,
  { cwd, tree, declarations }: { cwd: string; tree: string; declarations: DeclarationProof[] },
): void {
  if (!declarationsMatch(cwd, declarations)) {
    throw new Error('TypeScript declarations changed during verification. Run verification again.');
  }
  atomicWriteFile(scope.record, JSON.stringify({ files: scope.files, tree, declarations }));
}

export function typecheckEvidenceError(cwd: string, tree?: string): string | undefined {
  try {
    const scope = typecheckScope(cwd, tree);
    if (!scope) return undefined;
    if (existsSync(scope.record)) {
      const proof = JSON.parse(readFileSync(scope.record, 'utf8')) as {
        tree?: string;
        files?: string[];
        declarations?: DeclarationProof[];
      };
      const current = tree ?? verificationTree(cwd);
      const checked = new Set(proof.files);
      if (
        proof.tree &&
        current &&
        Array.isArray(proof.files) &&
        scope.files.every(file => checked.has(file)) &&
        Array.isArray(proof.declarations) &&
        declarationsMatch(cwd, proof.declarations) &&
        matchesVerificationTree(cwd, proof.tree, current)
      )
        return undefined;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return 'TypeScript verification inputs are missing. Run safeword project verify again.';
    }
    return 'Cannot read TypeScript typecheck evidence. Run safeword project verify again.';
  }
  return 'Missing a passing typecheck for the current TypeScript changes. Run safeword project verify and update verify.md.';
}
