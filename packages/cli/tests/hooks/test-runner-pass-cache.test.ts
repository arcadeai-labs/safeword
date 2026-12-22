import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { runTests } from '../../../../.safeword/hooks/lib/test-runner';

const repoRoot = nodePath.resolve(import.meta.dirname, '../../../..');
const temporaryDirectories: string[] = [];
const savedEnvironment: Record<string, string | undefined> = {};

beforeAll(() => {
  savedEnvironment.SAFEWORD_CLI = process.env.SAFEWORD_CLI;
  savedEnvironment.SAFEWORD_FAKE_TOOLS = process.env.SAFEWORD_FAKE_TOOLS;
  process.env.SAFEWORD_CLI = nodePath.join(repoRoot, 'packages/cli/src/cli.ts');
  process.env.SAFEWORD_FAKE_TOOLS = 'all';
});

afterAll(() => {
  process.env.SAFEWORD_CLI = savedEnvironment.SAFEWORD_CLI;
  process.env.SAFEWORD_FAKE_TOOLS = savedEnvironment.SAFEWORD_FAKE_TOOLS;
});

afterEach(() => {
  for (const directory of temporaryDirectories) {
    rmSync(directory, { force: true, recursive: true });
  }
  temporaryDirectories.length = 0;
});

function temporaryDirectory(prefix: string): string {
  const directory = mkdtempSync(nodePath.join(tmpdir(), prefix));
  temporaryDirectories.push(directory);
  return directory;
}

/**
 * A project whose test script appends one character to a counter file outside the
 * project, so the number of real runs is observable without touching the tree.
 */
function makeCountingProject(options: {
  git: boolean;
  exitCode?: number;
  rewritesSource?: boolean;
  /** Put the project in `app/` below the repository root, as in a monorepo package. */
  nested?: boolean;
}) {
  const repo = temporaryDirectory('safeword-pass-cache-');
  const project = options.nested ? nodePath.join(repo, 'app') : repo;
  mkdirSync(project, { recursive: true });
  const counter = nodePath.join(temporaryDirectory('safeword-pass-counter-'), 'runs');
  const quotedCounter = JSON.stringify(counter).replaceAll('"', String.raw`\"`);
  const exitCode = String(options.exitCode ?? 0);
  const rewrite = options.rewritesSource
    ? String.raw`require('fs').writeFileSync('index.js', 'export const value = 2;\n'); `
    : '';
  const script = `node -e "${rewrite}require('fs').appendFileSync(${quotedCounter}, 'x'); process.exit(${exitCode})"`;
  writeFileSync(nodePath.join(project, 'package-lock.json'), '{}\n');
  writeFileSync(
    nodePath.join(project, 'package.json'),
    `${JSON.stringify({ scripts: { 'test:done': script } }, undefined, 2)}\n`,
  );
  writeFileSync(nodePath.join(project, 'index.js'), 'export const value = 1;\n');
  if (options.git) {
    execFileSync('git', ['init', '-q'], { cwd: repo });
    execFileSync('git', ['add', '-A'], { cwd: repo });
    execFileSync(
      'git',
      ['-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-qm', 'init'],
      { cwd: repo },
    );
  }
  const runs = () => (existsSync(counter) ? readFileSync(counter, 'utf8').length : 0);
  return { project, runs };
}

describe('runTests reuses a pass on an unchanged tree (#9869)', () => {
  it('skips the second run when nothing changed since the last pass', () => {
    const { project, runs } = makeCountingProject({ git: true });

    expect(runTests(project).passed).toBe(true);
    const second = runTests(project);

    expect(runs()).toBe(1);
    expect(second.passed).toBe(true);
    expect(second.skipped).toBe(false);
    expect(second.output).toMatch(/unchanged/i);
  });

  it('skips the second run for a project below the repository root', () => {
    const { project, runs } = makeCountingProject({ git: true, nested: true });

    runTests(project);
    const second = runTests(project);

    expect(runs()).toBe(1);
    expect(second.output).toMatch(/unchanged/i);
  });

  it('re-runs after a tracked source file changes', () => {
    const { project, runs } = makeCountingProject({ git: true });

    runTests(project);
    writeFileSync(nodePath.join(project, 'index.js'), 'export const value = 2;\n');
    runTests(project);

    expect(runs()).toBe(2);
  });

  it('re-runs when the passing suite itself changed a tracked file', () => {
    const { project, runs } = makeCountingProject({ git: true, rewritesSource: true });

    expect(runTests(project).passed).toBe(true);
    writeFileSync(nodePath.join(project, 'index.js'), 'export const value = 1;\n');
    runTests(project);

    expect(runs()).toBe(2);
  });

  it.each([
    ['.gitattributes', '* text=auto\n'],
    ['.git/info/attributes', 'index.js text\n'],
  ])('re-runs after a line-ending-only edit that %s would normalize', (file, rule) => {
    const { project, runs } = makeCountingProject({ git: true });
    writeFileSync(nodePath.join(project, file), rule);

    runTests(project);
    writeFileSync(nodePath.join(project, 'index.js'), 'export const value = 1;\r\n');
    runTests(project);

    expect(runs()).toBe(2);
  });

  it('re-runs after editing a file whose name starts with a double quote', () => {
    const { project, runs } = makeCountingProject({ git: true });
    writeFileSync(nodePath.join(project, 'foo.js'), 'export const a = 1;\n');
    writeFileSync(nodePath.join(project, '"foo.js"'), 'export const b = 1;\n');

    runTests(project);
    writeFileSync(nodePath.join(project, '"foo.js"'), 'export const b = 2;\n');
    runTests(project);

    expect(runs()).toBe(2);
  });

  it('re-runs after a same-size edit that keeps the cached file timestamp', () => {
    const { project, runs } = makeCountingProject({ git: true });
    const source = nodePath.join(project, 'index.js');
    // Without ctime, size and mtime are git's only stat signals, as on hosts where ctime
    // is unreliable; an index stamped in the file's own instant makes the entry "racy",
    // which git must re-hash rather than trust.
    execFileSync('git', ['config', 'core.trustctime', 'false'], { cwd: project });
    const { mtime: sourceTime } = statSync(source);
    utimesSync(nodePath.join(project, '.git/index'), sourceTime, sourceTime);

    runTests(project);
    writeFileSync(source, 'export const value = 2;\n');
    utimesSync(source, sourceTime, sourceTime);
    runTests(project);

    expect(runs()).toBe(2);
  });

  it.each([['--assume-unchanged'], ['--skip-worktree']])(
    're-runs after editing a file the index marks %s',
    flag => {
      const { project, runs } = makeCountingProject({ git: true });
      execFileSync('git', ['update-index', flag, 'index.js'], { cwd: project });

      runTests(project);
      writeFileSync(nodePath.join(project, 'index.js'), 'export const value = 2;\n');
      runTests(project);

      expect(runs()).toBe(2);
    },
  );

  it('re-runs after editing a tracked file that .gitignore matches', () => {
    const { project, runs } = makeCountingProject({ git: true });
    writeFileSync(nodePath.join(project, '.gitignore'), 'index.js\n');

    runTests(project);
    writeFileSync(nodePath.join(project, 'index.js'), 'export const value = 2;\n');
    runTests(project);

    expect(runs()).toBe(2);
  });

  it('re-runs after a new untracked file appears', () => {
    const { project, runs } = makeCountingProject({ git: true });

    runTests(project);
    writeFileSync(nodePath.join(project, 'extra.js'), 'export const extra = true;\n');
    runTests(project);

    expect(runs()).toBe(2);
  });

  it('never reuses a failing run', () => {
    const { project, runs } = makeCountingProject({ git: true, exitCode: 1 });

    expect(runTests(project).passed).toBe(false);
    expect(runTests(project).passed).toBe(false);

    expect(runs()).toBe(2);
  });

  it('fails closed when the runner disappears after a pass', () => {
    const { project, runs } = makeCountingProject({ git: true });

    runTests(project);
    process.env.SAFEWORD_FAKE_TOOLS = 'only:bun';
    try {
      const second = runTests(project);

      expect(second.passed).toBe(false);
      expect(second.toolchainMissing).toBe(true);
    } finally {
      process.env.SAFEWORD_FAKE_TOOLS = 'all';
    }
    expect(runs()).toBe(1);
  });

  it.each([['*'], ['i*']])(
    'treats a configured project root of %s as a folder name, not a pattern',
    projectRoot => {
      const { project, runs } = makeCountingProject({ git: true });
      mkdirSync(nodePath.join(project, '.safeword'), { recursive: true });
      writeFileSync(
        nodePath.join(project, '.safeword/config.json'),
        `${JSON.stringify({ paths: { projectRoot } })}\n`,
      );
      mkdirSync(nodePath.join(project, projectRoot, 'tickets'), { recursive: true });
      execFileSync('git', ['add', '-A'], { cwd: project });
      execFileSync(
        'git',
        ['-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-qm', 'config'],
        { cwd: project },
      );

      runTests(project);
      writeFileSync(nodePath.join(project, 'index.js'), 'export const value = 2;\n');
      runTests(project);

      expect(runs()).toBe(2);
    },
  );

  it('keeps the pass when only the ticket folder changes', () => {
    const { project, runs } = makeCountingProject({ git: true });

    runTests(project);
    const ticket = nodePath.join(project, '.project/tickets/ABC123-example');
    mkdirSync(ticket, { recursive: true });
    writeFileSync(nodePath.join(ticket, 'verify.md'), '# Verify\n');
    runTests(project);

    expect(runs()).toBe(1);
  });

  it('keeps the pass when a tracked ticket file is edited, staged, and committed', () => {
    const { project, runs } = makeCountingProject({ git: true });
    const ticket = nodePath.join(project, '.project/tickets/ABC123-example');
    mkdirSync(ticket, { recursive: true });
    const verify = nodePath.join(ticket, 'verify.md');
    writeFileSync(verify, '# Verify\n');
    const git = (...arguments_: string[]) =>
      execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', ...arguments_], {
        cwd: project,
      });
    git('add', '-A');
    git('commit', '-qm', 'ticket');

    runTests(project);
    writeFileSync(verify, '# Verify\n\nAll green.\n');
    git('add', '-A');
    runTests(project);
    git('commit', '-qm', 'verify');
    runTests(project);

    expect(runs()).toBe(1);
  });

  it('re-runs after an uncommitted edit inside a submodule', () => {
    const { project, runs } = makeCountingProject({ git: true });
    const library = temporaryDirectory('safeword-pass-submodule-');
    const git = (cwd: string, ...arguments_: string[]) =>
      execFileSync(
        'git',
        [
          '-c',
          'user.email=t@example.com',
          '-c',
          'user.name=t',
          '-c',
          'protocol.file.allow=always',
          ...arguments_,
        ],
        { cwd, stdio: 'ignore' },
      );
    writeFileSync(nodePath.join(library, 'lib.js'), 'export const lib = 1;\n');
    git(library, 'init', '-q');
    git(library, 'add', '-A');
    git(library, 'commit', '-qm', 'lib');
    git(project, 'submodule', 'add', '-q', library, 'lib');
    git(project, 'commit', '-qm', 'submodule');

    runTests(project);
    writeFileSync(nodePath.join(project, 'lib/lib.js'), 'export const lib = 2;\n');
    runTests(project);

    expect(runs()).toBe(2);
  });

  it('always runs outside a git repository', () => {
    const { project, runs } = makeCountingProject({ git: false });

    runTests(project);
    runTests(project);

    expect(runs()).toBe(2);
  });

  it('leaves the user index and working tree untouched', () => {
    const { project } = makeCountingProject({ git: true });
    writeFileSync(nodePath.join(project, 'extra.js'), 'export const extra = true;\n');

    runTests(project);

    const status = execFileSync('git', ['status', '--porcelain'], {
      cwd: project,
      encoding: 'utf8',
    });
    expect(status).toBe('?? extra.js\n');
  });
});
