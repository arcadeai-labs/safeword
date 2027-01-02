import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const repoRoot = nodePath.resolve(import.meta.dirname, '../../../..');
const script = nodePath.join(repoRoot, 'scripts/verify-local.sh');

function packageScripts(directory: string): Record<string, string> {
  const manifest = readFileSync(nodePath.join(repoRoot, directory, 'package.json'), 'utf8');
  return (JSON.parse(manifest) as { scripts: Record<string, string> }).scripts;
}

describe('verify-local.sh', () => {
  let root = '';

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Run the script against a fake `bun` that logs each call. Calls matching `failing` fail, and
   * `plan` is the shell command generated for each kind.
   */
  function run(failing = 'nothing-fails', plan = 'echo ran plan $5') {
    root = mkdtempSync(nodePath.join(tmpdir(), 'verify-local-'));
    mkdirSync(nodePath.join(root, 'scripts'));
    mkdirSync(nodePath.join(root, 'bin'));
    const copy = nodePath.join(root, 'scripts/verify-local.sh');
    copyFileSync(script, copy);
    writeFileSync(
      nodePath.join(root, 'bin/bun'),
      `#!/bin/sh
case "$*" in *"${failing}"*) exit 3 ;; esac
case "$*" in
  *test-plan*) echo "${plan}" ;;
  *) echo "ran $*" ;;
esac
`,
      { mode: 0o755 },
    );
    return spawnSync('bash', [copy], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${nodePath.join(root, 'bin')}${nodePath.delimiter}${process.env.PATH ?? ''}`,
      },
    });
  }

  it('runs the quick checks and says what it leaves to CI', () => {
    const result = run();

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.match(/^ran .*$/gmu)).toEqual([
      'ran plan test',
      'ran plan build',
      'ran run typecheck',
      'ran run --cwd packages/website typecheck',
      'ran run --cwd packages/opencode-v2-plugin typecheck',
    ]);
    expect(result.stdout).toContain('Not run here: the full test suite and the acceptance tests');
  });

  it.each([
    ['--kind test', 'quick-tests'],
    ['packages/website', 'website-typecheck'],
  ])('continues past a failure in "%s", then reports it and fails', (failing, name) => {
    const result = run(failing);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain('ran run --cwd packages/opencode-v2-plugin typecheck');
    expect(result.stdout).not.toContain('Local checks passed');
    expect(result.stderr).toContain(`Failed: ${name}`);
  });

  it('reports every failed check', () => {
    const result = run('typecheck');

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Failed: typecheck website-typecheck opencode-typecheck');
  });

  it.each([
    ['a planned command fails', 'exit 4'],
    ['a plan is empty', ''],
  ])('fails when %s', (_case, plan) => {
    const result = run(undefined, plan);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Failed: quick-tests build');
  });

  // The tests above fake the planner. This one proves the real plan picks the quick subset.
  it('never selects the full CLI suite', () => {
    const result = spawnSync(
      'bun',
      ['packages/cli/src/cli.ts', 'project', 'test-plan', '--kind', 'test', '--json'],
      { cwd: repoRoot, encoding: 'utf8' },
    );
    expect(result.status, result.stderr).toBe(0);

    const { data } = JSON.parse(result.stdout) as {
      data: { plan: { cwd: string; command: string }[] };
    };
    const commands = data.plan.map(
      ({ cwd, command }) => `${nodePath.relative(repoRoot, cwd) || '.'}: ${command}`,
    );
    expect(commands).toContain('.: bun run test:done');
    expect(commands.filter(command => /^(?:\.|packages\/cli): /u.test(command))).toHaveLength(1);
    expect(packageScripts('.')['test:done']).toBe('bun run --cwd packages/cli test:done');
    expect(packageScripts('packages/cli')['test:done']).toContain('--config vitest.done.config.ts');
  });
});
