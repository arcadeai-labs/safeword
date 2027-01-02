/**
 * Pre-commit must catch a stale Codex plugin bundle when a commit changes CLI
 * source. `codex-plugin/runtime/cli.js` bundles `packages/cli/src/`, so a source
 * change committed without regenerating passed the hook and failed CI's lint job
 * (arcadeai-labs/safeword issue 14).
 *
 * The hook tests run the repository's real `.husky/pre-commit` the way husky
 * does (`sh -e` from the repository root) inside a scratch repository. Every
 * tool it calls is a stub, and `bun` fails the generated-surface gate on demand,
 * so they prove which staged states reach the gate and that its verdict decides
 * the commit. The last test runs the real gate's Codex-only mode.
 */

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createTemporaryDirectory,
  removeTemporaryDirectory,
  TIMEOUT_ACCEPTANCE_LANE,
  writeTestFile,
} from '../helpers.js';

const CLI_ROOT = nodePath.resolve(import.meta.dirname, '../..');
const REPO_ROOT = nodePath.resolve(CLI_ROOT, '../..');
const GATE = 'packages/cli/scripts/check-generated-surfaces.ts';
const SOURCE_FILE = 'packages/cli/src/review/job.ts';
const BUNDLE_FILE = 'packages/cli/codex-plugin/runtime/cli.js';

// Git exports GIT_DIR and GIT_INDEX_FILE to hooks; inherited, they would point
// the scratch repository's git commands at the real repository.
const environment = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
);

describe('pre-commit Codex bundle check for CLI source', () => {
  let repo: string;

  function git(...args: string[]): void {
    const result = spawnSync('git', args, { cwd: repo, env: environment, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }

  function writeExecutable(relativePath: string, content: string): void {
    writeTestFile(repo, relativePath, content);
    chmodSync(nodePath.join(repo, relativePath), 0o755);
  }

  function stageEdit(relativePath: string): void {
    writeTestFile(repo, relativePath, `// edited ${relativePath}\n`);
    git('add', relativePath);
  }

  function runPreCommit(gate: 'current' | 'stale' = 'current') {
    const result = spawnSync('/bin/sh', ['-e', '.husky/pre-commit'], {
      cwd: repo,
      encoding: 'utf8',
      env: {
        ...environment,
        PATH: `${nodePath.join(repo, 'stub-bin')}${nodePath.delimiter}${process.env.PATH ?? ''}`,
        ...(gate === 'stale' && { STALE_CODEX_BUNDLE: '1' }),
      },
    });
    const log = nodePath.join(repo, 'bun-calls.log');
    const bunCalls = existsSync(log) ? readFileSync(log, 'utf8').split('\n') : [];
    return {
      refused: result.status !== 0,
      output: `${result.stdout}${result.stderr}`,
      gateCalls: bunCalls.filter(call => call.startsWith(GATE)),
    };
  }

  beforeEach(() => {
    repo = createTemporaryDirectory();
    git('init', '--quiet');
    const hook = readFileSync(nodePath.join(REPO_ROOT, '.husky/pre-commit'), 'utf8');
    writeTestFile(repo, '.husky/pre-commit', hook);
    writeExecutable('scripts/dev', ['#!/bin/sh', String.raw`printf '%s\n' "$PATH"`, ''].join('\n'));
    writeExecutable('node_modules/.bin/lint-staged', '#!/bin/sh\n');
    writeExecutable(
      'stub-bin/bun',
      [
        '#!/bin/sh',
        String.raw`printf '%s\n' "$*" >> bun-calls.log`,
        `if [ "$1" = ${GATE} ] && [ -n "$STALE_CODEX_BUNDLE" ]; then`,
        `  echo '✗ Codex plugin' >&2`,
        '  exit 1',
        'fi',
        '',
      ].join('\n'),
    );
    for (const file of [SOURCE_FILE, BUNDLE_FILE, 'README.md']) writeTestFile(repo, file, '');
    git('add', '.');
    git(
      '-c',
      'user.name=Test User',
      '-c',
      'user.email=test@test.com',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '--quiet',
      '--no-verify',
      '-m',
      'initial',
    );
  });

  afterEach(() => {
    removeTemporaryDirectory(repo);
  });

  it('refuses a source change while the Codex bundle is stale', () => {
    stageEdit(SOURCE_FILE);

    const attempt = runPreCommit('stale');

    expect(attempt.gateCalls).toEqual([`${GATE} --codex-only`]);
    expect(attempt.refused).toBe(true);
    expect(attempt.output).toContain('✗ Codex plugin');
  });

  it('accepts the source change once the regenerated bundle is staged', () => {
    stageEdit(SOURCE_FILE);
    stageEdit(BUNDLE_FILE);

    const attempt = runPreCommit();

    expect(attempt.gateCalls).toEqual([GATE]);
    expect(attempt.refused).toBe(false);
  });

  it.each([
    ['modified', BUNDLE_FILE],
    ['untracked', 'packages/cli/codex-plugin/skills/new/SKILL.md'],
  ])('refuses while a regenerated bundle file is %s but unstaged', (_state, bundlePath) => {
    stageEdit(SOURCE_FILE);
    writeTestFile(repo, bundlePath, '// regenerated\n');

    const attempt = runPreCommit();

    expect(attempt.refused).toBe(true);
    expect(attempt.output).toContain('git add packages/cli/codex-plugin');
  });

  it.each([
    'vendor/arcade-reasoning/figure-it-out.md',
    'packages/cli/reasoning/figure-it-out.md',
    'packages/cli/scripts/generate-reasoning.ts',
    'packages/cli/templates/skills/figure-it-out/SKILL.md',
  ])('refuses a stale shared reasoning change to %s', path => {
    stageEdit(path);

    const attempt = runPreCommit('stale');

    expect(attempt.gateCalls).toEqual([GATE]);
    expect(attempt.refused).toBe(true);
  });

  it('adds no generated-surface check to a commit outside CLI source', () => {
    stageEdit('README.md');

    const attempt = runPreCommit('stale');

    expect(attempt.gateCalls).toEqual([]);
    expect(attempt.refused).toBe(false);
  });
});

describe('check-generated-surfaces.ts --codex-only', { timeout: TIMEOUT_ACCEPTANCE_LANE }, () => {
  it('compares only the Codex plugin', () => {
    const result = spawnSync('bun', ['scripts/check-generated-surfaces.ts', '--codex-only'], {
      cwd: CLI_ROOT,
      encoding: 'utf8',
    });
    const output = `${result.stdout}${result.stderr}`;

    expect(output).toContain('Codex plugin');
    expect(output).not.toMatch(/Claude|Cursor|Lifecycle|reasoning|generated surfaces/);
  });
});
