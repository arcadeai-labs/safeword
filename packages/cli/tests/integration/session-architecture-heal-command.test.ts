/**
 * The SessionStart architecture self-heal hook must invoke the canonical
 * `project architecture` command, not the retained `architecture` alias.
 *
 * Invoking the alias makes the CLI emit a `CLI_ALIAS_DEPRECATED` finding on
 * every session start, even when nothing changed — noisy output that dilutes
 * the health-check signal (issue #8143).
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createTemporaryDirectory, removeTemporaryDirectory, TIMEOUT_QUICK } from '../helpers';
import { candidatePlugin } from '../helpers/claude-candidate.js';

const HOOKS = nodePath.resolve(import.meta.dirname, '../../templates/hooks');

function runArchitectureHook(projectDirectory: string) {
  return spawnSync('bun', [nodePath.join(HOOKS, 'session-architecture-heal.ts')], {
    cwd: projectDirectory,
    input: JSON.stringify({
      hook_event_name: 'SessionStart',
      cwd: projectDirectory,
    }),
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: projectDirectory,
      SAFEWORD_PLUGIN_CLI: nodePath.join(candidatePlugin, 'runtime/cli.js'),
    },
    encoding: 'utf8',
    timeout: TIMEOUT_QUICK,
  });
}

describe('session-architecture-heal uses the canonical command', () => {
  let root: string;

  afterEach(() => {
    if (root !== undefined) removeTemporaryDirectory(root);
  });

  it('shells out to `project architecture`, not the deprecated `architecture` alias', () => {
    root = createTemporaryDirectory();
    const project = nodePath.join(root, 'project');
    mkdirSync(nodePath.join(project, '.safeword'), { recursive: true });
    writeFileSync(nodePath.join(project, '.git'), 'gitdir: elsewhere\n');
    writeFileSync(nodePath.join(project, '.safeword', 'SAFEWORD.md'), '# enrolled\n');

    // Stub the project's own source CLI so it records the exact argv.
    const log = nodePath.join(root, 'architecture-argv.log');
    mkdirSync(nodePath.join(project, 'packages/cli/src'), { recursive: true });
    writeFileSync(nodePath.join(project, 'packages/cli/package.json'), '{"name":"safeword"}\n');
    writeFileSync(
      nodePath.join(project, 'packages/cli/src/cli.ts'),
      `import { appendFileSync } from 'node:fs';\nappendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)));\n`,
    );

    const result = spawnSync('bun', [nodePath.join(HOOKS, 'session-architecture-heal.ts')], {
      input: JSON.stringify({
        session_id: 'canonical-command-test',
        hook_event_name: 'SessionStart',
        cwd: project,
      }),
      cwd: project,
      env: { ...process.env, CLAUDE_PROJECT_DIR: project },
      encoding: 'utf8',
      timeout: TIMEOUT_QUICK,
    });

    expect(result.status, result.stderr).toBe(0);
    const args = JSON.parse(readFileSync(log, 'utf8')) as string[];
    expect(args).toEqual(['project', 'architecture']);
  });

  it('preserves a staged architecture document during a merge and heals it afterward', () => {
    root = createTemporaryDirectory();
    mkdirSync(nodePath.join(root, '.safeword'));
    mkdirSync(nodePath.join(root, 'src', 'auth'), { recursive: true });
    writeFileSync(nodePath.join(root, '.safeword', 'SAFEWORD.md'), '# enrolled\n');
    writeFileSync(nodePath.join(root, 'package.json'), '{"name":"fixture"}');
    writeFileSync(nodePath.join(root, 'src', 'auth', 'index.ts'), 'export const auth = true;\n');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
    git('init', '-b', 'main');
    git('config', 'user.name', 'Fixture');
    git('config', 'user.email', 'fixture@example.com');
    git('config', 'commit.gpgsign', 'false');

    const runHook = () => runArchitectureHook(root);

    const initial = runHook();
    expect(initial.status, initial.stderr).toBe(0);
    const document = nodePath.join(root, '.project', 'architecture.generated.md');
    git('add', '.');
    git('commit', '-m', 'Initial architecture');
    git('checkout', '-b', 'feature');
    mkdirSync(nodePath.join(root, 'src', 'billing'));
    writeFileSync(
      nodePath.join(root, 'src', 'billing', 'index.ts'),
      'export const billing = true;\n',
    );
    writeFileSync(
      document,
      readFileSync(document, 'utf8').replace(
        'No description yet — awaiting prose.',
        'Owns sign-in.',
      ),
    );
    git('add', '.');
    git('commit', '-m', 'Add billing');
    git('checkout', 'main');
    git('merge', '--no-commit', '--no-ff', 'feature');
    const statusBefore = git('status', '--porcelain');
    const before = readFileSync(document, 'utf8');
    expect(statusBefore).toContain('M  .project/architecture.generated.md');

    const during = runHook();
    expect(during.status, during.stderr).toBe(0);
    expect(readFileSync(document, 'utf8')).toBe(before);
    expect(git('status', '--porcelain')).toBe(statusBefore);

    git('commit', '-m', 'Merge feature');
    const afterward = runHook();
    expect(afterward.status, afterward.stderr).toBe(0);
    expect(readFileSync(document, 'utf8')).toContain('### billing');
    expect(readFileSync(document, 'utf8')).toContain('Owns sign-in.');
    const fresh = runHook();
    expect(fresh.status, fresh.stderr).toBe(0);
    expect(fresh.stdout).toContain('Architecture documents are unchanged');
  });

  it.each(['.venv', 'custom-env'])(
    'keeps architecture current when a dependency installs schemas inside %s',
    environment => {
      root = createTemporaryDirectory();
      mkdirSync(nodePath.join(root, '.safeword'));
      mkdirSync(nodePath.join(root, 'src', 'auth'), { recursive: true });
      writeFileSync(nodePath.join(root, '.safeword', 'SAFEWORD.md'), '# enrolled\n');
      writeFileSync(nodePath.join(root, 'pyproject.toml'), '[project]\nname = "fixture"\n');
      writeFileSync(nodePath.join(root, 'src', 'auth', '__init__.py'), 'pass\n');

      const initial = runArchitectureHook(root);
      expect(initial.status, initial.stderr).toBe(0);
      const document = nodePath.join(root, '.project', 'architecture.generated.md');
      const before = readFileSync(document, 'utf8');

      const dependency = nodePath.join(root, environment, 'lib', 'site-packages', 'package');
      mkdirSync(dependency, { recursive: true });
      writeFileSync(
        nodePath.join(root, environment, 'pyvenv.cfg'),
        'include-system-site-packages = false\n',
      );
      writeFileSync(nodePath.join(dependency, 'schema.prisma'), 'model Dependency {}\n');

      const installed = runArchitectureHook(root);
      expect(installed.status, installed.stderr).toBe(0);
      expect(installed.stdout).toContain('Architecture documents are unchanged');
      expect(readFileSync(document, 'utf8')).toBe(before);

      writeFileSync(nodePath.join(root, 'schema.prisma'), 'model User {}\n');
      const changed = runArchitectureHook(root);
      expect(changed.status, changed.stderr).toBe(0);
      expect(readFileSync(document, 'utf8')).not.toBe(before);
    },
  );

  it.each(['lib/python3.12/site-packages', 'Lib/site-packages'])(
    'keeps root-local venv schemas in %s out of the architecture fingerprint',
    sitePackages => {
      root = createTemporaryDirectory();
      mkdirSync(nodePath.join(root, '.safeword'));
      mkdirSync(nodePath.join(root, 'src', 'auth'), { recursive: true });
      writeFileSync(nodePath.join(root, '.safeword', 'SAFEWORD.md'), '# enrolled\n');
      writeFileSync(nodePath.join(root, 'pyproject.toml'), '[project]\nname = "fixture"\n');
      writeFileSync(nodePath.join(root, 'src', 'auth', '__init__.py'), 'pass\n');

      const initial = runArchitectureHook(root);
      expect(initial.status, initial.stderr).toBe(0);
      const document = nodePath.join(root, '.project', 'architecture.generated.md');
      const before = readFileSync(document, 'utf8');

      writeFileSync(nodePath.join(root, 'pyvenv.cfg'), 'include-system-site-packages = false\n');
      const dependency = nodePath.join(root, sitePackages, 'package');
      mkdirSync(dependency, { recursive: true });
      writeFileSync(nodePath.join(dependency, 'schema.prisma'), 'model Dependency {}\n');

      const installed = runArchitectureHook(root);
      expect(installed.status, installed.stderr).toBe(0);
      expect(installed.stdout).toContain('Architecture documents are unchanged');
      expect(readFileSync(document, 'utf8')).toBe(before);

      mkdirSync(nodePath.join(root, 'lib'), { recursive: true });
      writeFileSync(nodePath.join(root, 'lib', 'project.prisma'), 'model User {}\n');
      const changed = runArchitectureHook(root);
      expect(changed.status, changed.stderr).toBe(0);
      expect(readFileSync(document, 'utf8')).not.toBe(before);
    },
  );
});
