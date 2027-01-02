import { spawn, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runProjectChecks } from '../../src/commands/project-checks.js';
import { runTests } from '../../templates/hooks/lib/test-runner.js';
import { createTemporaryDirectory, initGitRepo, removeTemporaryDirectory } from '../helpers.js';

const cli = nodePath.resolve(import.meta.dirname, '../../src/cli.ts');

/**
 * `project verify` records a pass the Done gate can reuse (arcadeai-labs/safeword#164). A stand-in
 * `npm` logs each script it is asked to run, outside the project, so real runs are countable and
 * a script's behavior can change without touching the fingerprinted code.
 */
describe('the Done gate reuses a project verify pass', () => {
  let project: string;
  let outside: string;

  beforeEach(() => {
    project = createTemporaryDirectory();
    outside = createTemporaryDirectory();
    const npm = nodePath.join(outside, 'npm');
    writeFileSync(
      npm,
      [
        '#!/bin/sh',
        // `npm audit` belongs to the dependency lane and needs no network here.
        '[ "$1" = run ] || exit 0',
        `echo "$2" >> '${outside}/log'`,
        `if [ -f '${outside}/'"$2" ]; then . '${outside}/'"$2"; fi`,
        '',
      ].join('\n'),
    );
    chmodSync(npm, 0o755);
    vi.stubEnv('PATH', [outside, process.env.PATH].join(nodePath.delimiter));
    vi.stubEnv('SAFEWORD_CLI', cli);
    writeFileSync(nodePath.join(project, 'index.js'), 'export const value = 1;\n');
    // The lockfile selects npm, so the stand-in runs.
    writeFileSync(nodePath.join(project, 'package-lock.json'), '{}\n');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    removeTemporaryDirectory(project);
    removeTemporaryDirectory(outside);
  });

  function useScripts(...names: string[]) {
    const scripts = Object.fromEntries(names.map(name => [name, 'stand-in']));
    writeFileSync(nodePath.join(project, 'package.json'), `${JSON.stringify({ scripts })}\n`);
    initGitRepo(project);
  }

  /** Shell for a script to run; a script with none succeeds. */
  function script(name: string, body: string) {
    writeFileSync(nodePath.join(outside, name), `${body}\n`);
  }

  function takeRuns(): string[] {
    const log = nodePath.join(outside, 'log');
    const runs = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
    rmSync(log, { force: true });
    return runs;
  }

  function verify(): number | null {
    return spawnSync('bun', [cli, 'project', 'verify', '--json'], {
      cwd: project,
      encoding: 'utf8',
    }).status;
  }

  it('closes without running the tests again, even after ticket records change', () => {
    useScripts('test', 'test:bdd', 'build');
    expect(verify()).toBe(0);
    expect(takeRuns()).toEqual(['test', 'test:bdd', 'build']);

    const ticket = nodePath.join(project, '.project/tickets/ABC123-example');
    mkdirSync(ticket, { recursive: true });
    writeFileSync(nodePath.join(ticket, 'verify.md'), '# Verify\n');
    const gate = runTests(project);

    expect(gate.passed).toBe(true);
    expect(gate.output).toMatch(/already passed/i);
    expect(takeRuns()).toEqual([]);
  });

  it.each([
    { scripts: ['test', 'test:done', 'test:bdd'], ran: ['test', 'test:done', 'test:bdd'] },
    { scripts: ['test:ci', 'test', 'test:bdd'], ran: ['test:ci', 'test', 'test:bdd'] },
  ])("verify also runs the gate's own command when it differs: $scripts", ({ scripts, ran }) => {
    useScripts(...scripts);
    expect(verify()).toBe(0);
    expect(takeRuns()).toEqual(ran);

    expect(runTests(project).passed).toBe(true);
    expect(takeRuns()).toEqual([]);
  });

  it("does not record a pass when only the gate's own command fails", () => {
    useScripts('test', 'test:done');
    script('test:done', 'exit 3');

    expect(verify()).toBe(3);
    takeRuns();
    expect(runTests(project).passed).toBe(false);
    expect(takeRuns()).toEqual(['test:done']);
  });

  it('runs the tests again after the code changes', () => {
    useScripts('test');
    expect(verify()).toBe(0);
    takeRuns();
    appendFileSync(nodePath.join(project, 'index.js'), 'export const more = 2;\n');

    runTests(project);
    expect(takeRuns()).toEqual(['test']);
  });

  it.each(['test', 'build'])('does not record a pass when %s changes the code', name => {
    useScripts('test', 'build');
    script(name, `echo 'export const value = 2;' > '${project}/index.js'`);
    expect(verify()).toBe(0);
    takeRuns();

    runTests(project);
    expect(takeRuns()).toEqual(['test']);

    writeFileSync(nodePath.join(project, 'index.js'), 'export const value = 1;\n');
    // The gate may have recorded the rewritten tree; the original tree was never validated.
    runTests(project);
    expect(takeRuns()).toEqual(['test']);
  });

  it('says so when a passing run could not be saved for the gate', () => {
    useScripts('test', 'build');
    expect(runProjectChecks(project, 'verify')).toMatchObject({ state: 'healthy', findings: [] });

    script('build', `echo 'export const value = 2;' > '${project}/index.js'`);
    expect(runProjectChecks(project, 'verify')).toMatchObject({
      state: 'healthy',
      findings: [{ code: 'TEST_PASS_NOT_SAVED', severity: 'info' }],
    });
  });

  it("stops the gate's own command when it never finishes, and says what to do", () => {
    useScripts('test:ci', 'test');
    script('test', 'exec sleep 30');
    const started = Date.now();
    const result = runProjectChecks(project, 'verify', 1000);

    expect(Date.now() - started).toBeLessThan(20_000);
    expect(result.errors).toMatchObject([{ message: 'test exited 1' }]);
    expect(result.errors[0]?.detail).toContain('test:done');
    expect(existsSync(nodePath.join(project, '.git/safeword-test-pass.json'))).toBe(false);
  });

  it("reports when the project's pinned tools could not be applied", () => {
    useScripts('test');
    const mise = nodePath.join(outside, 'mise');
    writeFileSync(mise, '#!/bin/sh\necho "config is not trusted" >&2\nexit 1\n');
    chmodSync(mise, 0o755);

    const result = runProjectChecks(project, 'verify');
    expect(result.findings).toMatchObject([
      { code: 'PINNED_TOOLS_NOT_APPLIED', severity: 'warning' },
    ]);
    expect(result.findings[0]?.message).toContain('config is not trusted');
  });

  it.each(['test', 'test:bdd', 'build'])('does not record a pass when %s fails', name => {
    useScripts('test', 'test:bdd', 'build');
    script(name, 'exit 4');
    expect(verify()).toBe(4);
    takeRuns();

    runTests(project);
    expect(takeRuns()).toEqual(['test', 'test:bdd']);
  });

  it('withdraws an earlier pass when verify then fails on the same code', () => {
    useScripts('test');
    expect(runTests(project).passed).toBe(true);
    script('test', 'exit 5');
    expect(verify()).toBe(5);
    takeRuns();

    expect(runTests(project).passed).toBe(false);
    expect(takeRuns()).toEqual(['test']);
  });

  it('does not keep or record a pass when verify is interrupted', async () => {
    useScripts('test', 'test:bdd');
    expect(runTests(project).passed).toBe(true);
    takeRuns();
    // The acceptance script signals that it started, then outlives the kill below.
    script('test:bdd', `touch '${outside}/started'; sleep 2`);
    const running = spawn('bun', [cli, 'project', 'verify'], { cwd: project, stdio: 'ignore' });
    const exited = new Promise(resolve => running.once('exit', resolve));
    await vi.waitFor(
      () => {
        expect(existsSync(nodePath.join(outside, 'started'))).toBe(true);
      },
      { timeout: 30_000, interval: 50 },
    );
    running.kill('SIGKILL');
    await exited;
    rmSync(nodePath.join(outside, 'test:bdd'));
    takeRuns();

    runTests(project);
    expect(takeRuns()).toEqual(['test', 'test:bdd']);
  });

  it('does not keep a pass when verify is interrupted before any check starts', async () => {
    useScripts('test');
    expect(runTests(project).passed).toBe(true);
    takeRuns();
    // Looking up the pinned tools comes before the first check.
    const mise = nodePath.join(outside, 'mise');
    writeFileSync(mise, `#!/bin/sh\ntouch '${outside}/started'\nsleep 2\n`);
    chmodSync(mise, 0o755);
    const running = spawn('bun', [cli, 'project', 'verify'], { cwd: project, stdio: 'ignore' });
    const exited = new Promise(resolve => running.once('exit', resolve));
    await vi.waitFor(
      () => {
        expect(existsSync(nodePath.join(outside, 'started'))).toBe(true);
      },
      { timeout: 30_000, interval: 50 },
    );
    running.kill('SIGKILL');
    await exited;
    rmSync(mise);

    runTests(project);
    expect(takeRuns()).toEqual(['test']);
  });

  it('ignores a pass claimed only in verify.md', () => {
    useScripts('test');
    script('test', 'exit 6');
    const ticket = nodePath.join(project, '.project/tickets/ABC123-example');
    mkdirSync(ticket, { recursive: true });
    writeFileSync(
      nodePath.join(ticket, 'verify.md'),
      '**Test Suite:** ✅ 10/10 tests pass (safeword project verify)\n',
    );

    expect(runTests(project).passed).toBe(false);
    expect(takeRuns()).toEqual(['test']);
  });

  it('runs the tests in the same environment as the gate', () => {
    useScripts('test', 'build');
    vi.stubEnv('CLAUDE_PROJECT_DIR', project);
    script('test', `[ -z "$CLAUDE_PROJECT_DIR" ]`);

    expect(verify()).toBe(0);
  });
});
