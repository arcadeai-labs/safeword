import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runProjectChecks } from '../../src/commands/project-checks.js';
import * as plans from '../../src/test-plan/resolve.js';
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

  it.each([
    { scenario: 'no typecheck script', config: 'tsconfig.json' },
    {
      scenario: 'a passing root script that skips the referenced app',
      config: 'tsconfig.app.json',
    },
  ])('rejects a broken TypeScript caller with $scenario', ({ config }) => {
    initGitRepo(cwd);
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
    const scripts: Record<string, string> = { test: 'node --check smoke.js' };
    if (config !== 'tsconfig.json') {
      scripts.typecheck = 'tsc --noEmit';
      writeJson('tsconfig.json', { files: [], references: [{ path: `./${config}` }] });
    }
    writeJson('package.json', { name: 'fixture', version: '1.0.0', scripts });
    writeJson('package-lock.json', { lockfileVersion: 3, packages: {} });
    writeTestFile(cwd, 'smoke.js', 'console.log(42);');
    writeJson(config, {
      compilerOptions: { strict: true, skipLibCheck: true, types: [], target: 'ES2022' },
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
    const compile = () => spawnSync(tsc, ['--noEmit', '-p', config], { cwd, encoding: 'utf8' });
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
