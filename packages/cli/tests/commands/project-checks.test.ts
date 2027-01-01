import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runProjectChecks } from '../../src/commands/project-checks.js';
import * as plans from '../../src/test-plan/resolve.js';
import { evaluateDoneEvidence } from '../../templates/hooks/lib/done-gate.js';
import { finalizeReadinessReceipt } from '../../templates/hooks/lib/pr-readiness-guard.js';
import {
  createTemporaryDirectory,
  initGitRepo,
  removeTemporaryDirectory,
  writeTestFile,
} from '../helpers.js';

const cli = nodePath.resolve(import.meta.dirname, '../../dist/cli.js');
describe('project evidence commands', () => {
  let cwd: string;

  beforeEach(() => {
    cwd = createTemporaryDirectory();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    removeTemporaryDirectory(cwd);
  });

  function invoke(command: string, base?: string) {
    return spawnSync('bun', [cli, 'project', command, '--json'], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, AUDIT_SCOPE_REQUEST: 'diff', SAFEWORD_AUDIT_BASE_REF: base },
    });
  }

  it('reports absent lanes without claiming a successful suite', () => {
    const result = invoke('verify');
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      state: 'action_required',
      data: {
        checks: ['verify', 'bdd', 'build', 'typecheck', 'deps'].map(name => ({
          name,
          status: 'skipped',
        })),
      },
    });
  });

  function setupTypeScript() {
    vi.stubEnv('npm_config_offline', 'true');
    const tsc = nodePath.join(cwd, 'node_modules/.bin/tsc');
    mkdirSync(nodePath.dirname(tsc), { recursive: true });
    symlinkSync(
      realpathSync(nodePath.resolve(import.meta.dirname, '../../node_modules/.bin/tsc')),
      tsc,
    );
    const writeJson = (file: string, value: object) => {
      writeTestFile(cwd, file, JSON.stringify(value));
    };
    writeJson('package-lock.json', { lockfileVersion: 3, packages: {} });
    return { tsc, writeJson };
  }

  function evidenceFixture() {
    initGitRepo(cwd);
    const ticket = '.project/tickets/ABC123-example';
    writeTestFile(
      cwd,
      `${ticket}/ticket.md`,
      '---\nid: ABC123\ntype: task\nstatus: done\nphase: done\n---\n',
    );
    writeTestFile(cwd, '.gitignore', 'node_modules/\n');
    const report = (line: string) => {
      writeTestFile(cwd, `${ticket}/verify.md`, `**PR Scope:** ✅ In scope\n${line}\n`);
    };
    report('**Typecheck:** ✅ Clean');
    const git = (...args: string[]) => execFileSync('git', args, { cwd });
    const commit = () => {
      git('add', '-A');
      git('commit', '-qm', 'fixture');
    };
    const done = () =>
      evaluateDoneEvidence({
        projectDir: cwd,
        ticketDir: nodePath.join(cwd, ticket),
        ticketType: 'task',
      });
    const ready = () => finalizeReadinessReceipt(cwd, 'ABC123');
    return { report, commit, git, done, ready };
  }

  it('does not drop a committed TypeScript edit behind a ticket-only commit on main', () => {
    const { commit, git, done, ready } = evidenceFixture();
    commit();
    git('branch', '-M', 'main');
    writeTestFile(cwd, 'api.ts', 'export const value: string = 1;');
    commit();
    writeTestFile(cwd, '.project/tickets/ABC123-example/log.md', 'ticket closed');
    commit();
    expect(done().ok).toBe(false);
    expect(ready()).toBe(false);
  });

  it('requires compiler evidence for the changed project even when a sibling passes', () => {
    const { commit, git, done, ready } = evidenceFixture();
    const { writeJson } = setupTypeScript();
    writeJson('package.json', {
      name: 'fixture',
      version: '1.0.0',
      scripts: { typecheck: 'node --check sibling.js' },
    });
    writeTestFile(cwd, 'sibling.js', 'const ok = true;');
    commit();
    git('checkout', '-qb', 'fix');
    writeTestFile(cwd, 'app/api.ts', 'export const value: string = 1;');
    commit();
    const result = invoke('verify');
    expect.soft(JSON.parse(result.stdout).state).not.toBe('healthy');
    expect.soft(done()).toMatchObject({ ok: false, reason: expect.stringMatching(/typecheck/iu) });
    expect(ready()).toBe(false);
  });

  it('accepts a real pass across ticket edits and a commit, and rejects edits after the pass', () => {
    const { commit, git, report, done, ready } = evidenceFixture();
    const { writeJson } = setupTypeScript();
    writeJson('package.json', { name: 'fixture', version: '1.0.0' });
    writeJson('tsconfig.json', { compilerOptions: { strict: true, skipLibCheck: true } });
    writeTestFile(cwd, 'api.ts', 'export const value = 1;');
    commit();
    git('checkout', '-qb', 'fix');
    writeTestFile(cwd, 'README.md', 'Docs only');
    report('');
    expect(done().ok).toBe(true);
    writeTestFile(cwd, 'api.ts', 'export const value = 2;');
    for (const line of ['', '**Typecheck:** Skipped', '**Typecheck:** ✅ Clean']) {
      report(line);
      expect.soft(done().ok).toBe(false);
    }
    const result = invoke('verify');
    expect(result.status, result.stdout).toBe(0);
    writeTestFile(cwd, '.project/tickets/ABC123-example/log.md', 'done');
    expect(done()).toEqual({ ok: true });
    commit();
    expect(ready()).toBe(true);
    writeTestFile(cwd, 'api.ts', 'export const value: string = 3;');
    commit();
    expect.soft(done().ok).toBe(false);
    expect(ready()).toBe(false);
    git('restore', '--source=HEAD^', 'api.ts');
    writeJson('tsconfig.json', { compilerOptions: { strict: false } });
    expect(done().ok).toBe(false);
  });

  it('reports a broken caller even when a dirty sibling fails first', () => {
    const { commit, done } = evidenceFixture();
    const { writeJson } = setupTypeScript();
    const config = { compilerOptions: { strict: true, skipLibCheck: true }, include: ['src'] };
    writeJson('tsconfig.json', config);
    writeJson('other/tsconfig.json', config);
    writeTestFile(cwd, 'other/src/count.ts', 'export const count: number = 1;');
    writeTestFile(cwd, 'src/api.ts', 'export const nameOf = (): string => "Ada";');
    writeTestFile(cwd, 'src/caller.ts', 'import {nameOf} from "./api"; nameOf().length;');
    commit();
    writeTestFile(cwd, 'other/src/count.ts', 'export const count: number = "bad";');
    writeTestFile(cwd, 'src/api.ts', 'export const nameOf = (): string | null => null;');

    const result = invoke('verify');
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('TS2322');
    expect(result.stdout).toContain('TS2531');
    expect(done().ok).toBe(false);
  });

  it('preserves a failed script and still reports covered and uncovered changes', () => {
    const { commit } = evidenceFixture();
    const { writeJson } = setupTypeScript();
    writeJson('package.json', {
      name: 'fixture',
      scripts: { typecheck: 'echo script-failed >&2 && exit 4' },
    });
    writeJson('app/tsconfig.json', { compilerOptions: { skipLibCheck: true } });
    commit();
    writeTestFile(cwd, 'orphan.ts', 'export const a = 1;');
    writeTestFile(cwd, 'app/value.ts', 'export const value: number = "bad";');

    const result = invoke('verify');
    expect(result.status).toBe(4);
    expect(result.stdout).toContain('script-failed');
    expect(result.stdout).toContain('orphan.ts');
    expect(result.stdout).toContain('TS2322');
  });

  it('does not credit an excluded file or a disabled compiler with a passing typecheck', () => {
    const { commit, git, ready } = evidenceFixture();
    const { writeJson } = setupTypeScript();
    writeJson('package.json', { name: 'fixture', version: '1.0.0' });
    writeJson('tsconfig.json', {
      compilerOptions: { skipLibCheck: true },
      include: ['sibling.ts'],
    });
    writeTestFile(cwd, 'sibling.ts', 'export const other = 1;');
    commit();
    git('checkout', '-qb', 'fix');
    writeTestFile(cwd, 'api.ts', 'export const value: string = 4;');
    commit();
    const excluded = invoke('verify');
    expect(excluded.status).toBeGreaterThan(0);
    expect(excluded.stdout).toMatch(/did not cover .*api\.ts/u);
    expect(ready()).toBe(false);
    writeJson('tsconfig.json', { compilerOptions: { noCheck: true } });
    const disabled = invoke('verify');
    expect(disabled.status).toBeGreaterThan(0);
    expect(disabled.stdout).toContain('noCheck');
  });

  it('withdraws a previous pass when verification fails on the same commit', () => {
    const { commit, git, ready } = evidenceFixture();
    const { tsc, writeJson } = setupTypeScript();
    writeJson('tsconfig.json', { compilerOptions: { skipLibCheck: true } });
    commit();
    git('checkout', '-qb', 'fix');
    writeTestFile(cwd, 'value.ts', 'export const n = 1;');
    commit();
    const passed = invoke('verify');
    expect(passed.status, passed.stdout).toBe(0);
    expect(ready()).toBe(true);

    // Restore the ignored compiler before asking for readiness. Only the
    // failed verification distinguishes this checkout from the passing one.
    const compiler = realpathSync(tsc);
    rmSync(tsc);
    const failed = invoke('verify');
    symlinkSync(compiler, tsc);
    expect(failed.stdout).toContain('No local TypeScript compiler');
    expect(ready()).toBe(false);
  });

  it('invalidates a pass if a generated declaration changes outside Git', () => {
    const { commit, done, ready } = evidenceFixture();
    const { writeJson } = setupTypeScript();
    writeTestFile(cwd, '.gitignore', 'node_modules/\nignored.d.ts\n');
    writeJson('tsconfig.json', { compilerOptions: { skipLibCheck: true } });
    commit();
    writeTestFile(cwd, 'ignored.d.ts', 'type Quantity = number;');
    writeTestFile(cwd, 'value.ts', 'export const n: Quantity = 1;');
    const result = invoke('verify');
    expect(result.status, result.stdout).toBe(0);
    commit();
    expect(done().ok).toBe(true);
    expect(ready()).toBe(true);
    writeTestFile(cwd, 'ignored.d.ts', 'type Quantity = string;');
    expect(done().ok).toBe(false);
    rmSync(nodePath.join(cwd, 'ignored.d.ts'));
    expect(ready()).toBe(false);
  });

  it('checks a mixed JS/TS project without trying to overwrite its JavaScript', () => {
    const { commit } = evidenceFixture();
    const { writeJson } = setupTypeScript();
    writeJson('tsconfig.json', { compilerOptions: { allowJs: true, skipLibCheck: true } });
    writeTestFile(cwd, 'dep.js', 'export const n = 2;');
    commit();
    writeTestFile(cwd, 'value.ts', 'import {n} from "./dep"; export const v: number = n;');
    const result = invoke('verify');
    expect(result.status, result.stdout).toBe(0);
    expect(result.stdout).toContain('Typechecked tsconfig.json');
  });

  it('honors inherited options without writing caches or accepting disabled checks', () => {
    const { writeJson } = setupTypeScript();
    writeJson('package.json', { name: 'fixture', version: '1.0.0' });
    writeJson('tsconfig.json', { extends: './base.json' });
    writeJson('base.json', { compilerOptions: { incremental: true, skipLibCheck: true } });
    writeTestFile(cwd, 'value.ts', 'export const n = 1;');
    const result = invoke('verify');
    expect(result.status, result.stdout).toBe(0);
    expect.soft(readdirSync(cwd)).not.toContain('tsconfig.tsbuildinfo');
    writeJson('base.json', { compilerOptions: { noCheck: true } });
    const disabled = invoke('verify');
    expect(disabled.status).toBeGreaterThan(0);
    expect(disabled.stdout).toContain('noCheck');
  });

  it('checks the project that extends a changed shared compiler config', () => {
    const { commit } = evidenceFixture();
    const { writeJson } = setupTypeScript();
    writeJson('tsconfig.json', { extends: './config/tsconfig.base.json' });
    writeJson('config/tsconfig.base.json', { compilerOptions: { strict: false } });
    writeTestFile(cwd, 'value.ts', 'export const n: string = null;');
    commit();
    writeJson('config/tsconfig.base.json', { compilerOptions: { strict: true } });
    const broken = invoke('verify');
    expect(broken.stdout).toContain('TS2322');
    writeTestFile(cwd, 'value.ts', 'export const n: string = "ok";');
    const fixed = invoke('verify');
    expect(fixed.status, fixed.stdout).toBe(0);
  });

  it('checks dependent projects on a clean checkout without writing build outputs', () => {
    const { commit } = evidenceFixture();
    const { writeJson } = setupTypeScript();
    writeJson('package.json', {
      name: 'fixture',
      version: '1.0.0',
      scripts: { typecheck: 'tsc -p tsconfig.json --noEmit' },
    });
    // The root sees the edited library only through its downstream consumer.
    writeJson('tsconfig.json', { files: [], references: [{ path: './app' }] });
    const options = { strict: true, skipLibCheck: true, types: [] };
    writeJson('lib/tsconfig.json', {
      compilerOptions: { ...options, composite: true, rootDir: './src', outDir: './dist' },
    });
    writeJson('app/tsconfig.json', { compilerOptions: options, references: [{ path: '../lib' }] });
    writeJson('lib/package.json', { name: 'my-lib', types: './dist/index.d.ts' });
    symlinkSync(nodePath.join(cwd, 'lib'), nodePath.join(cwd, 'node_modules/my-lib'), 'dir');
    writeTestFile(cwd, 'lib/src/index.ts', 'export const value = "ok";');
    writeTestFile(
      cwd,
      'app/index.ts',
      'import { value } from "my-lib"; export const n = value.length;',
    );

    commit();
    const clean = invoke('verify');
    expect(clean.status, clean.stdout).toBe(0);
    writeTestFile(cwd, 'lib/src/index.ts', 'export const value = null;');
    const broken = invoke('verify');
    expect(broken.status).toBeGreaterThan(0);
    expect(broken.stdout).toMatch(/app\/index\.ts.*error TS/);
    const files = (dir: string) => new Set(readdirSync(nodePath.join(cwd, dir)));
    expect(files('app')).toEqual(new Set(['index.ts', 'tsconfig.json']));
    expect(files('lib')).toEqual(new Set(['src', 'package.json', 'tsconfig.json']));
  });

  it.each([
    { scenario: 'no typecheck script', config: 'tsconfig.json' },
    {
      scenario: 'a passing root script that skips the referenced app',
      config: 'tsconfig.app.json',
    },
  ])('rejects a broken TypeScript caller with $scenario', ({ config }) => {
    initGitRepo(cwd);
    const { tsc, writeJson } = setupTypeScript();
    const scripts: Record<string, string> = { test: 'node --check smoke.js' };
    if (config !== 'tsconfig.json') {
      scripts.typecheck = 'tsc --noEmit';
      writeJson('tsconfig.json', { files: [], references: [{ path: `./${config}` }] });
    }
    writeJson('package.json', { name: 'fixture', version: '1.0.0', scripts });
    writeTestFile(cwd, 'smoke.js', 'console.log(42);');
    writeJson(config, {
      compilerOptions: {
        strict: true,
        skipLibCheck: true,
        types: [],
        target: 'ES2022',
        incremental: true,
      },
      include: ['app/*.ts'],
    });
    writeTestFile(cwd, 'app/api.ts', 'export function nameOf(): string { return "A"; }');
    writeTestFile(
      cwd,
      'app/caller.ts',
      'import { nameOf } from "./api"; export const n = nameOf().length;',
    );
    writeTestFile(cwd, '.gitignore', 'node_modules/\n');
    execFileSync('git', ['add', '.'], { cwd });
    execFileSync('git', ['commit', '-qm', 'base'], { cwd });

    // The smoke test stays green. Only the unchanged caller reveals the regression.
    const compile = () =>
      spawnSync(tsc, ['--noEmit', '--incremental', 'false', '-p', config], {
        cwd,
        encoding: 'utf8',
      });
    expect(compile().status).toBe(0);
    writeTestFile(cwd, 'app/api.ts', 'export function nameOf(): string | null { return null; }');
    const diagnostic = compile();
    expect(diagnostic.status).toBeGreaterThan(0);
    expect(diagnostic.stdout).toMatch(/caller\.ts.*error TS2531/);
    if (scripts.typecheck) execFileSync(tsc, ['--noEmit'], { cwd });

    const broken = invoke('verify');

    writeTestFile(
      cwd,
      'app/caller.ts',
      'import { nameOf } from "./api"; export const n = nameOf()?.length ?? 0;',
    );
    expect(compile().status).toBe(0);
    const repaired = invoke('verify');
    expect(repaired.status).toBe(0);
    expect(readdirSync(cwd).filter(file => file.endsWith('.tsbuildinfo'))).toEqual([]);

    const check = (name: string, status: string) => expect.objectContaining({ name, status });
    const control = JSON.parse(repaired.stdout);
    expect(control.state).toBe('healthy');
    expect.soft(control.data.checks).toContainEqual(check('typecheck', 'completed'));

    const report = JSON.parse(broken.stdout);
    expect(report.data.checks).toContainEqual(check('verify', 'completed'));
    expect(report.data.checks).toContainEqual(check('typecheck', 'failed'));
    expect(report.state).toBe('failed');
    expect(broken.status).toBeGreaterThan(0);
    expect(broken.stdout).toContain('caller.ts');
  });

  it.each(['verify', 'bdd'])(
    'preserves the first %s failure, including output, and finishes later lanes',
    first => {
      const commands: Record<string, string> = {
        [first]: 'echo broken >&2; exit 7',
        typecheck: 'exit 4',
      };
      vi.spyOn(plans, 'resolveTestPlan').mockImplementation((root, { kind } = {}) => [
        {
          language: 'javascript',
          runner: 'npm',
          available: true,
          cwd: root,
          command: commands[kind ?? ''] ?? 'echo ran',
        },
      ]);
      const result = runProjectChecks(cwd, 'verify');
      expect(result.exitCode).toBe(7);
      expect(result.errors.map(error => error.message)).toEqual([
        `${first} exited 7`,
        'typecheck exited 4',
      ]);
      expect(result.data).toMatchObject({
        checks: expect.arrayContaining([
          expect.objectContaining({ name: first, stderr: 'broken\n' }),
          expect.objectContaining({ name: 'deps', stdout: 'ran\n' }),
        ]),
      });
    },
  );

  it('reports a failed git preflight, cleans up the probe and still checks every lane', () => {
    vi.stubEnv('TMPDIR', cwd);
    vi.stubEnv('PATH', cwd);
    const plan = vi.spyOn(plans, 'resolveTestPlan').mockReturnValue([]);
    const result = runProjectChecks(cwd, 'verify');
    expect(result.findings).toMatchObject([{ code: 'LOCAL_EVIDENCE_LIMITS', severity: 'warning' }]);
    expect(plan.mock.calls.map(([, options]) => options?.kind)).toEqual([
      'verify',
      'bdd',
      'build',
      'typecheck',
      'deps',
    ]);
    expect(readdirSync(cwd)).toEqual([]);
  });

  it.each(['verify', 'build', 'bdd'])(
    'distinguishes a broken %s plan generator from a successful empty plan',
    name => {
      vi.spyOn(plans, 'resolveTestPlan').mockImplementation((_root, options) => {
        if (options?.kind === name) throw new Error('invalid manifest');
        return [];
      });
      expect(runProjectChecks(cwd, 'verify')).toMatchObject({
        ok: false,
        errors: [
          {
            message: `${name} exited 1`,
            detail: 'Evidence generation failed: Error: invalid manifest',
          },
        ],
      });
    },
  );

  it('rejects an unknown audit base before scanning the repository', () => {
    initGitRepo(cwd);
    const result = invoke('audit', 'no-such-ref');
    expect(result.status).toBe(2);
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      data: {
        checks: [
          { name: 'quality', status: 'failed', stderr: expect.stringContaining('no-such-ref') },
        ],
      },
    });
  });

  it('runs packaged audit helpers without installed project hooks', () => {
    initGitRepo(cwd);
    writeFileSync(nodePath.join(cwd, 'README.md'), '# base\n');
    execFileSync('git', ['add', '.'], { cwd });
    execFileSync('git', ['commit', '-qm', 'base'], { cwd });
    writeFileSync(nodePath.join(cwd, 'README.md'), '# updated\n');
    const result = invoke('audit', 'HEAD');
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      data: {
        checks: ['quality', 'principles', 'domains'].map(name => ({
          name,
          status: 'completed',
        })),
      },
    });
  });

  it('resolves canonical and legacy persona references and flags the unmatched code', () => {
    initGitRepo(cwd);
    const directory = nodePath.join(cwd, '.project/tickets/demo');
    mkdirSync(directory, { recursive: true });
    writeFileSync(nodePath.join(cwd, '.project/personas.md'), '## Platform Operator (PLO)\n');
    execFileSync('git', ['add', '.'], { cwd });
    execFileSync('git', ['commit', '-qm', 'base'], { cwd });
    writeFileSync(nodePath.join(directory, 'spec.md'), '**Persona:** (PLO) (PO) (BAD)\n');
    const result = invoke('audit', 'HEAD');
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      findings: [
        { code: 'E009', severity: 'error', message: expect.stringContaining('code BAD ') },
      ],
    });
  });
});
