/**
 * Git utilities for CLI operations
 */

import { execFileSync } from 'node:child_process';
import nodePath from 'node:path';

import { exists } from './fs.js';

/**
 * Check if directory is a git repository
 * @param cwd
 */
export function isGitRepo(cwd: string): boolean {
  return exists(nodePath.join(cwd, '.git'));
}

/** The git worktree root at/above cwd, or undefined outside any repository. */
export function gitToplevel(cwd: string): string | undefined {
  try {
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    return top === '' ? undefined : top;
  } catch {
    return undefined;
  }
}

/**
 * Absolute paths git ignores beneath cwd, both folders and files; empty outside a repository.
 * `--directory` reports a wholly ignored folder once instead of listing its contents. A folder
 * that also holds a tracked file cannot collapse, so git lists its ignored files one by one;
 * keeping those too means an ignored manifest there is still skipped (#9867).
 */
export function gitIgnoredPaths(cwd: string): Set<string> {
  try {
    const output = execFileSync(
      'git',
      ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'],
      { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    return new Set(
      output
        .split('\0')
        .filter(Boolean)
        .map(path => nodePath.resolve(cwd, path)),
    );
  } catch {
    return new Set();
  }
}
