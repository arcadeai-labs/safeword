import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import nodePath from 'node:path';

/**
 * Two named feature proofs can inspect one completed CLI run. Cache only captured
 * output, never a live project or log path. Each assertion gets its own copy.
 */
export function sharedReviewResult<T>(run: () => Promise<T>): () => Promise<T> {
  let result: Promise<T> | undefined;
  return async () => {
    result ??= run();
    return structuredClone(await result);
  };
}

/**
 * Receipts are signed for the project's real path. Restore the complete tree at
 * that path between sequential cases, including keys, ledger and any Git state.
 * Keep the private root reserved and the pristine copy outside the working tree.
 */
export function snapshotReviewedProject(root: string, cleanup: string[]): () => string {
  const snapshot = mkdtempSync(nodePath.join(tmpdir(), 'safeword-reviewed-'));
  cleanup.push(snapshot);
  cpSync(root, snapshot, { recursive: true, verbatimSymlinks: true });
  return () => {
    for (const entry of readdirSync(root)) {
      rmSync(nodePath.join(root, entry), { recursive: true, force: true });
    }
    cpSync(snapshot, root, { recursive: true, verbatimSymlinks: true });
    return root;
  };
}

const trustedReviewerDirectories = new Set<string>();

export function cleanupTrustedReviewerDirectories(): void {
  for (const directory of trustedReviewerDirectories) {
    rmSync(directory, { recursive: true, force: true });
  }
  trustedReviewerDirectories.clear();
}

/**
 * What a compatible reviewer advertises when asked what it supports.
 *
 * Fake reviewers must advertise every flag the runtime requires, or candidate
 * selection discards them and a test fails as `not_installed` for reasons that
 * have nothing to do with what it is testing. Adding a required capability
 * used to mean editing nine copies of these strings; it is one edit here.
 *
 * `--model` is included because the alternate-model route asks for it, even
 * though the runtime does not require it for selection.
 */
export const REVIEWER_CAPABILITIES = {
  claude: [
    '--output-format',
    '--json-schema',
    '--no-session-persistence',
    '--disable-slash-commands',
    '--setting-sources',
    '--strict-mcp-config',
    '--tools',
    '--model',
  ].join(' '),
  codex: [
    '--json',
    '--sandbox',
    '--skip-git-repo-check',
    '--ephemeral',
    '--ignore-user-config',
    '--ignore-rules',
    '--disable',
    '--config',
    '--model',
    '--output-schema',
  ].join(' '),
  opencode: ['--format', '--pure', '--model'].join(' '),
} as const satisfies Record<'claude' | 'codex' | 'opencode', string>;

export function claudeReviewerShellPrelude(): string {
  return String.raw`#!/bin/sh
set -eu
if [ "${'$'}{1:-}" = "--version" ]; then printf 'claude 1.0.0\n'; exit 0; fi
if printf '%s' "$*" | /usr/bin/grep -q -- '--help'; then
  printf '%s\n' '${REVIEWER_CAPABILITIES.claude}'
  exit 0
fi
payload=$(cat)
dispatch_id=$(printf '%s' "$payload" | sed -n 's/.*"dispatch_id":"\([^"]*\)".*/\1/p')`;
}

/**
 * macOS scans each new executable on its first launch. That takes ~170 ms idle and far longer when
 * scans queue under load, so launch a fake once before a timed capability probe does. Every fake
 * answers `--help`; some treat any other call as a review and hang.
 */
export function primeFakeReviewer(executable: string): void {
  const result = spawnSync(executable, ['--help'], { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`Fake reviewer ${executable} did not start: ${result.stderr}`, {
      cause: result.error,
    });
  }
}

/**
 * Reviewer discovery deliberately rejects executables beneath writable
 * ancestry such as /tmp. Put positive-path fake binaries under a private,
 * current-user-owned directory so tests exercise the real trust policy instead
 * of bypassing it. Rejection tests should continue to use ordinary temp roots.
 */
export function createTrustedReviewerDirectory(prefix: string): string {
  const root = nodePath.join(homedir(), '.cache', 'safeword-test-reviewers');
  mkdirSync(root, { recursive: true, mode: 0o700 });
  chmodSync(root, 0o700);
  const directory = mkdtempSync(nodePath.join(root, prefix));
  trustedReviewerDirectories.add(directory);
  return directory;
}
