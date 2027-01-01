import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { evaluateDoneEvidence } from '../../templates/hooks/lib/done-gate.js';
import { runTests } from '../../templates/hooks/lib/test-runner.js';
import {
  createTemporaryDirectory,
  initGitRepo,
  removeTemporaryDirectory,
  writeTestFile,
} from '../helpers.js';

const cli = path.resolve(import.meta.dirname, '../../src/cli.ts');
const stop = path.resolve(import.meta.dirname, '../../templates/hooks/stop-quality.ts');
const ticket = '.project/tickets/ABC123-check-deps';
const record = '.git/safeword-test-pass.json';
const fixture = { root: '' };

function write(file: string, content: string) {
  writeTestFile(fixture.root, file, content);
}

function read(file: string): string {
  return readFileSync(path.join(fixture.root, file), 'utf8');
}

function npm(...args: string[]) {
  execFileSync('npm', [...args, '--offline', '--ignore-scripts', '--no-audit', '--no-fund'], {
    cwd: fixture.root,
    stdio: 'pipe',
  });
}

function requireVersion(version: string) {
  const name = 'fixture-lib';
  write('local/package.json', JSON.stringify({ name, version }));
  npm('pack', './local');
  write(
    'package.json',
    JSON.stringify({
      name: 'fixture',
      scripts: { 'test:done': 'node count.cjs' },
      devDependencies: { [name]: `file:./${name}-${version}.tgz` },
    }),
  );
  npm('install', '--package-lock-only');
}

function closeTicket(): string {
  const verdict = evaluateDoneEvidence({
    projectDir: fixture.root,
    ticketDir: path.join(fixture.root, ticket),
    ticketType: 'task',
  });
  return verdict.ok ? '' : (verdict.reason ?? 'missing reason');
}

function stopSession(): string {
  const result = spawnSync('bun', [stop], {
    cwd: fixture.root,
    encoding: 'utf8',
    input: JSON.stringify({ session_id: 'fixture', cwd: fixture.root }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: fixture.root },
  });
  expect(result.status, result.stderr).toBe(0);
  if (result.stdout.trim() === '') {
    expect(read(`${ticket}/ticket.md`)).toContain('status: done');
    return '';
  }
  const decision = JSON.parse(result.stdout);
  expect(decision.decision).toBe('block');
  expect(read(`${ticket}/ticket.md`)).toContain('status: in_progress');
  return decision.reason;
}

beforeEach(() => {
  fixture.root = createTemporaryDirectory();
  initGitRepo(fixture.root);
  vi.stubEnv('SAFEWORD_CLI', cli);
  vi.stubEnv('SAFEWORD_AGENT_RUNTIME', undefined);
  write('.gitignore', 'node_modules/\n');
  write('.safeword/SAFEWORD.md', '# enrolled\n');
  write(
    `${ticket}/ticket.md`,
    '---\nid: ABC123\ntype: task\nphase: done\nstatus: in_progress\n---\n',
  );
  write(`${ticket}/verify.md`, '# Verify\n\n**PR Scope:** ✅ Diff matches ticket scope\n');
  write('.project/quality-state-fixture.json', JSON.stringify({ activeTicket: 'ABC123' }));
  // The test succeeds even with an old or missing package. A gate must refuse it BEFORE execution.
  write('count.cjs', "require('node:fs').appendFileSync('.git/runs', 'x');\n");
});

afterEach(() => {
  vi.unstubAllEnvs();
  removeTemporaryDirectory(fixture.root);
});

describe.each([
  { gate: 'Stop', check: stopSession },
  { gate: 'ticket close', check: closeTicket },
])('$gate validates the installed test environment', ({ check }) => {
  it.each([
    { change: 'installed only', cached: true },
    { change: 'installed only', cached: false },
    { change: 'manifest and lock', cached: true },
    { change: 'manifest and lock', cached: false },
  ])(
    'rejects stale dependencies ($change, cached=$cached) and recovers after npm ci',
    ({ change, cached }) => {
      requireVersion('1.0.0');
      npm('ci');
      expect(closeTicket()).toBe('');
      expect(read('.git/runs')).toBe('x');
      expect(existsSync(path.join(fixture.root, record))).toBe(true);
      if (!cached) rmSync(path.join(fixture.root, record));
      if (change === 'installed only') {
        write(
          'node_modules/fixture-lib/package.json',
          JSON.stringify({ name: 'fixture-lib', version: '0.9.0' }),
        );
      } else {
        requireVersion('2.0.0');
      }

      const reason = check();
      expect(reason).toContain('npm ci');
      expect(reason).toMatch(/dependenc/i);
      expect(read('.git/runs')).toBe('x');
      expect(existsSync(path.join(fixture.root, record))).toBe(false);

      // The project itself still returns zero on the stale install.
      npm('run', 'test:done');
      expect(read('.git/runs')).toBe('xx');
      npm('ci');
      expect(check()).toBe('');
      expect(read('.git/runs')).toBe('xxx');
      expect(runTests(fixture.root).output).toContain('already passed');
      expect(read('.git/runs')).toBe('xxx');
    },
    30_000,
  );
});

it.each(['child', '@scope/child'])(
  'rejects an unrecorded nested %s before cache reuse and execution',
  child => {
    requireVersion('1.0.0');
    npm('ci');
    expect(closeTicket()).toBe('');
    const nested = `node_modules/fixture-lib/node_modules/${child}/package.json`;
    write(nested, JSON.stringify({ name: child, version: '0.9.0' }));
    expect(closeTicket()).toContain('npm ci');
    expect(existsSync(path.join(fixture.root, record))).toBe(false);
    expect(stopSession()).toContain(child);
    expect(read('.git/runs')).toBe('x');
    npm('ci');
    expect(closeTicket()).toBe('');
    expect(read('.git/runs')).toBe('xx');
  },
  30_000,
);

it('checks the lock npm uses when npm-shrinkwrap.json is present', () => {
  requireVersion('1.0.0');
  const lock = read('package-lock.json');
  write('npm-shrinkwrap.json', lock);
  rmSync(path.join(fixture.root, 'package-lock.json'));
  const major = Number(execFileSync('npm', ['--version'], { encoding: 'utf8' }).split('.', 1)[0]);
  if (major >= 12) {
    expect(closeTicket()).toContain('Rename npm-shrinkwrap.json to package-lock.json');
    write('package-lock.json', lock);
  }
  npm('ci');
  expect(closeTicket()).toBe('');
  const ignored = major >= 12 ? 'npm-shrinkwrap.json' : 'package-lock.json';
  write(ignored, '{}');
  expect(closeTicket()).toBe('');
  write(ignored, lock);
  const selected = major >= 12 ? 'package-lock.json' : 'npm-shrinkwrap.json';
  write(selected, '{}');
  const reason = closeTicket();
  expect(reason).toContain(selected);
  expect(reason).toContain('npm ci');
  expect(existsSync(path.join(fixture.root, record))).toBe(false);
}, 30_000);

it('refuses missing installation evidence even with a plausible package manifest', () => {
  requireVersion('1.0.0');
  write(
    'node_modules/fixture-lib/package.json',
    JSON.stringify({ name: 'fixture-lib', version: '1.0.0' }),
  );
  expect(closeTicket()).toContain('npm ci');
  expect(existsSync(path.join(fixture.root, '.git/runs'))).toBe(false);
});

it('leaves a project with no tests alone even if its dependencies are missing', () => {
  write('package.json', JSON.stringify({ devDependencies: { absent: '1.0.0' } }));
  expect(runTests(fixture.root)).toMatchObject({ passed: true, skipped: true });
});

it('discards a previous pass when the package manager goes missing', () => {
  requireVersion('1.0.0');
  npm('ci');
  expect(closeTicket()).toBe('');
  vi.stubEnv('SAFEWORD_FAKE_TOOLS', 'none:npm');
  expect(runTests(fixture.root)).toMatchObject({ passed: false, toolchainMissing: true });
  expect(read('.git/runs')).toBe('x');
  expect(existsSync(path.join(fixture.root, record))).toBe(false);
});

it('rejects a successful script that changes the installation during the run', () => {
  requireVersion('1.0.0');
  npm('ci');
  write('count.cjs', "require('node:fs').unlinkSync('node_modules/fixture-lib/package.json');");
  expect(closeTicket()).toContain('npm ci');
  expect(existsSync(path.join(fixture.root, record))).toBe(false);
});

it('checks a hoisted dependency and rejects a workspace-local copy shadowing it', () => {
  requireVersion('1.0.0');
  const pkg = JSON.parse(read('package.json'));
  write(
    'package.json',
    JSON.stringify({
      name: 'root',
      private: true,
      workspaces: ['packages/*'],
      scripts: pkg.scripts,
    }),
  );
  write(
    'packages/lib/package.json',
    JSON.stringify({
      name: 'lib',
      version: '1.0.0',
      devDependencies: { 'fixture-lib': 'file:../../fixture-lib-1.0.0.tgz' },
    }),
  );
  npm('install', '--package-lock-only');
  npm('ci');
  expect(closeTicket()).toBe('');
  write(
    'packages/lib/node_modules/fixture-lib/package.json',
    JSON.stringify({ name: 'fixture-lib', version: '0.9.0' }),
  );
  expect(closeTicket()).toContain('npm ci');
  expect(read('.git/runs')).toBe('x');
});

it.each([
  { child: 'packages/a', workspaces: undefined },
  { child: 'packages/a', script: 'unit' },
  { child: 'custom/frontend', workspaces: undefined },
  { child: 'custom/frontend', workspaces: ['packages/*'] },
  { child: 'custom/frontend', before: 'node --version && ' },
  { child: 'ignored/frontend' },
  { child: 'custom/frontend', script: 'test:ci -- --changed' },
])(
  'checks the independent install of $child delegated to by the root (workspaces=$workspaces)',
  ({ child, workspaces, before = '', script = 'test' }) => {
    write('.gitignore', 'node_modules/\nignored/\n');
    write(
      'package.json',
      JSON.stringify({
        name: 'root',
        workspaces,
        scripts: { test: `${before}npm --prefix ${child} run ${script}` },
      }),
    );
    write('package-lock.json', '{}');
    write('local/package.json', JSON.stringify({ name: 'fixture-lib', version: '1.0.0' }));
    npm('pack', './local');
    write(
      `${child}/package.json`,
      JSON.stringify({
        name: 'a',
        scripts: { [script.split(' ', 1)[0] ?? 'test']: 'node ../../count.cjs' },
        dependencies: { 'fixture-lib': 'file:../../fixture-lib-1.0.0.tgz' },
      }),
    );
    write('count.cjs', "require('node:fs').appendFileSync('../../.git/runs','x');");
    npm('--prefix', child, 'install');
    expect(closeTicket()).toBe('');
    expect(read('.git/runs')).toBe('x');
    write(
      `${child}/node_modules/fixture-lib/package.json`,
      JSON.stringify({ name: 'fixture-lib', version: '0.9.0' }),
    );
    expect(closeTicket()).toContain('npm ci');
    expect(stopSession()).toContain('npm ci');
    expect(read('.git/runs')).toBe('x');
    expect(existsSync(path.join(fixture.root, record))).toBe(false);
  },
);

it.each(['frontend', 'frontend/packages/a'])('checks the owning workspace for %s', target => {
  const test = target === 'frontend' ? 'test' : 'unit';
  write(
    'package.json',
    JSON.stringify({ scripts: { test: `npm --prefix ${target} run ${test}` } }),
  );
  write('package-lock.json', '{}');
  write(
    'frontend/package.json',
    JSON.stringify({
      name: 'frontend',
      workspaces: ['packages/*'],
      scripts: { test: 'npm run unit -w a' },
    }),
  );
  write('local/package.json', JSON.stringify({ name: 'fixture-lib', version: '1.0.0' }));
  npm('pack', './local');
  write(
    'frontend/packages/a/package.json',
    JSON.stringify({
      name: 'a',
      scripts: { unit: 'node ../../../count.cjs' },
      dependencies: { 'fixture-lib': 'file:../../../fixture-lib-1.0.0.tgz' },
    }),
  );
  write('count.cjs', "require('node:fs').appendFileSync('../../../.git/runs','x');");
  npm('--prefix', 'frontend', 'install');
  expect(closeTicket()).toBe('');
  write(
    'frontend/node_modules/fixture-lib/package.json',
    JSON.stringify({ name: 'fixture-lib', version: '0.9.0' }),
  );
  expect(stopSession()).toContain('npm ci');
  expect(closeTicket()).toContain('/frontend and retry');
  expect(read('.git/runs')).toBe('x');
});

it('checks a shared installation once per plan, including on a cache hit', () => {
  requireVersion('1.0.0');
  const pkg = JSON.parse(read('package.json'));
  pkg.scripts['test:bdd'] = 'node count.cjs';
  write('package.json', JSON.stringify(pkg));
  npm('ci');
  const log = path.join(fixture.root, '.git/plans');
  write(
    'plan.ts',
    `import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(log)}, 'x');
await import(${JSON.stringify(cli)});`,
  );
  vi.stubEnv('SAFEWORD_CLI', path.join(fixture.root, 'plan.ts'));

  expect(closeTicket()).toBe('');
  expect(read('.git/runs')).toBe('xx');
  expect(read('.git/plans')).toBe('xx');
  expect(runTests(fixture.root).output).toContain('already passed');
  expect(read('.git/runs')).toBe('xx');
  expect(read('.git/plans')).toBe('xxx');
}, 30_000);

it('rechecks the separate installation used only by acceptance tests', () => {
  requireVersion('1.0.0');
  npm('ci');
  write(
    'packages/acceptance/package.json',
    JSON.stringify({
      name: 'acceptance',
      scripts: { 'test:bdd': 'node check.cjs' },
      dependencies: { 'fixture-lib': 'file:../../fixture-lib-1.0.0.tgz' },
    }),
  );
  npm('--prefix', 'packages/acceptance', 'install');
  write(
    'packages/acceptance/check.cjs',
    "require('node:fs').unlinkSync('node_modules/fixture-lib/package.json');",
  );
  const reason = closeTicket();
  expect(reason).toContain('npm ci');
  expect(reason).toContain('packages/acceptance');
  expect(existsSync(path.join(fixture.root, record))).toBe(false);
}, 30_000);
