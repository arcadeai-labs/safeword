import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runProjectChecks } from '../../src/commands/project-checks.js';
import * as plans from '../../src/test-plan/resolve.js';
import { createTemporaryDirectory, initGitRepo, removeTemporaryDirectory } from '../helpers.js';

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

  it('finds only the changed learning and runs packaged helpers without installed project hooks', () => {
    initGitRepo(cwd);
    const directory = nodePath.join(cwd, '.project/learnings');
    mkdirSync(directory, { recursive: true });
    writeFileSync(nodePath.join(directory, 'old.md'), '# old');
    execFileSync('git', ['add', '.'], { cwd });
    execFileSync('git', ['commit', '-qm', 'base'], { cwd });
    writeFileSync(nodePath.join(directory, 'new.md'), '# new');
    const result = invoke('audit', 'HEAD');
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      state: 'action_required',
      findings: [{ code: 'W006', message: expect.stringContaining('new.md') }],
      data: {
        checks: ['quality', 'learnings', 'principles', 'domains'].map(name => ({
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
