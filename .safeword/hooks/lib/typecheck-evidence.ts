import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { closestDefaultMergeBase } from './closest-base-ref.js';
import { atomicWriteFile } from './jsonl-spool.js';
import { nearestGitTree } from './project-directory.js';
import { isMetaPath, projectMetaPaths } from './quality-state.js';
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

export function workspaceConfigs(cwd: string): string[] {
  const names = gitOutput(cwd, [
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '-z',
    '--',
    'tsconfig*.json',
    '*/tsconfig*.json',
  ]);
  if (names === undefined) throw new Error('Cannot list TypeScript projects.');
  return names
    .split('\0')
    .filter(file => isTypeScriptConfig(file) && !isVendored(file))
    .map(file => nodePath.resolve(cwd, file))
    .filter(file => existsSync(file));
}

// A base can have any name. On the close path follow local extends without
// executing project code. The compiler still owns parsing and diagnostics.
function inheritedConfigs(cwd: string): Set<string> {
  const pending = workspaceConfigs(cwd);
  const bases = new Set<string>();
  while (pending.length) {
    const config = pending.pop();
    if (!config || !existsSync(config)) continue;
    const source = readFileSync(config, 'utf8');
    if (!source.includes('"extends"')) continue;
    const parse =
      (globalThis as { Bun?: { JSONC?: { parse: typeof JSON.parse } } }).Bun?.JSONC?.parse ??
      JSON.parse;
    let values: unknown[];
    try {
      values = [parse(source).extends].flat();
    } catch {
      // Node-only adapters can see JSONC. Treat literal relative paths as
      // candidates when comments or trailing commas prevent a strict parse.
      values = [...source.matchAll(/"(\.[^"\r\n]*)"/gu)].map(match => match[1]);
    }
    for (const value of values) {
      if (typeof value !== 'string' || !value.startsWith('.')) continue;
      const base = nodePath.resolve(
        nodePath.dirname(config),
        value.endsWith('.json') ? value : value + '.json',
      );
      if (!base.startsWith(cwd + nodePath.sep) || bases.has(base)) continue;
      bases.add(base);
      pending.push(base);
    }
  }
  return bases;
}

const DEPENDENCY = /^(?:package(?:-lock)?\.json|yarn\.lock|bun\.lockb?|pnpm-lock\.yaml)$/u;

// An already committed fix can precede the ticket-only commit that closes it.
// With no branch divergence, compare against the parent of the last TypeScript change.
function comparisonBase(cwd: string): string | undefined {
  const head = gitOutput(cwd, ['rev-parse', '--verify', 'HEAD']);
  if (!head) return undefined;
  const resolved = closestDefaultMergeBase(cwd);
  if (resolved.state === 'found') {
    if (resolved.sha !== head) return resolved.sha;
    const branch = gitOutput(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
    if (branch && branch !== 'main' && branch !== 'master') return resolved.sha;
  }
  // A later docs or other-language commit must not hide a pending TS edit.
  const parents = gitOutput(cwd, [
    'log',
    '-1',
    '--format=%P',
    'HEAD',
    '--',
    '*.ts',
    '*.tsx',
    '*.mts',
    '*.cts',
    'tsconfig*.json',
    '*/tsconfig*.json',
    ...projectMetaPaths(cwd).map(dir => ':(exclude,literal)' + dir),
  ]);
  if (parents === undefined) throw new Error('Cannot determine the TypeScript comparison commit.');
  // With no parent, the initial sources are the delivery. Enumerate the
  // index just as on an unborn branch instead of comparing HEAD to itself.
  return parents.split(' ')[0] || undefined;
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
  const base = comparisonBase(cwd);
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
  const files = typecheckInputs(cwd, (tracked + added).split('\0'));
  return files.length ? { files, record } : undefined;
}

export function typecheckInputs(cwd: string, changed: string[]): string[] {
  let inherited: Set<string> | undefined;
  return changed.filter(file => {
    if (!file || isVendored(file)) return false;
    const name = nodePath.basename(file);
    if (isMetaPath(file, cwd)) return false;
    if (file.endsWith('.json') && !isTypeScriptConfig(file) && !DEPENDENCY.test(name)) {
      inherited ??= inheritedConfigs(cwd);
      return inherited.has(nodePath.resolve(cwd, file));
    }
    return (
      isTypeScriptFile(file) ||
      isTypeScriptConfig(file) ||
      (DEPENDENCY.test(name) && findTsconfigUp(cwd, file) !== null)
    );
  });
}

// New generated files can change module resolution or add global types.
// Ask Git for ignored directories as units so we can prune dependency trees
// before descending into them. Only compiler-read files need content digests.
export function ignoredTypeScriptNames(cwd: string): Set<string> {
  const listing = gitOutput(cwd, [
    'ls-files',
    '--others',
    '--ignored',
    '--exclude-standard',
    '--directory',
    '-z',
  ]);
  if (listing === undefined) throw new Error('Cannot list generated TypeScript inputs.');
  const names = new Set<string>();
  const visit = (file: string, directory: boolean) => {
    if (!file || isVendored(file)) return;
    if (directory) {
      for (const child of readdirSync(nodePath.join(cwd, file), { withFileTypes: true })) {
        visit(nodePath.join(file, child.name), child.isDirectory());
      }
    } else if (isTypeScriptFile(file)) names.add(file);
  };
  for (const file of listing.split('\0')) visit(file, file.endsWith('/'));
  return names;
}

function namesDigest(names: Set<string>): string {
  return createHash('sha256')
    .update([...names].toSorted().join('\0'))
    .digest('hex');
}

// Keep digests for local sources the compiler read, never the dependency tree.
export type SourceProof = [file: string, digest: string];

function sourcesMatch(cwd: string, sources: SourceProof[]): boolean {
  for (const [file, digest] of sources) {
    const path = nodePath.resolve(cwd, file);
    if (nodePath.relative(cwd, path) !== file || file.startsWith('..') || !isTypeScriptFile(file)) {
      throw new Error('Invalid source path in typecheck evidence.');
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
  scope: TypecheckScope & { ignoredNames: Set<string> },
  { cwd, tree, sources }: { cwd: string; tree: string; sources: SourceProof[] },
): void {
  // The verification tree already authenticates every Git-visible source.
  const generated = sources.filter(([file]) => scope.ignoredNames.has(file));
  const digest = namesDigest(scope.ignoredNames);
  if (digest !== namesDigest(ignoredTypeScriptNames(cwd)) || !sourcesMatch(cwd, generated)) {
    throw new Error('TypeScript inputs changed during verification. Run verification again.');
  }
  atomicWriteFile(
    scope.record,
    JSON.stringify({
      files: scope.files,
      tree,
      sources: generated,
      ignoredNames: digest,
    }),
  );
}

export function typecheckEvidenceError(cwd: string, tree?: string): string | undefined {
  try {
    const scope = typecheckScope(cwd, tree);
    if (!scope) return undefined;
    if (existsSync(scope.record)) {
      const proof = JSON.parse(readFileSync(scope.record, 'utf8')) as {
        tree?: string;
        ignoredNames?: string;
        files?: string[];
        sources?: SourceProof[];
      };
      const current = tree ?? verificationTree(cwd);
      const checked = new Set(proof.files);
      if (
        proof.tree &&
        current &&
        Array.isArray(proof.files) &&
        scope.files.every(file => checked.has(file)) &&
        proof.ignoredNames === namesDigest(ignoredTypeScriptNames(cwd)) &&
        Array.isArray(proof.sources) &&
        sourcesMatch(cwd, proof.sources) &&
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
