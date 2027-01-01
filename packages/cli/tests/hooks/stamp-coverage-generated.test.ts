/**
 * The implement-phase stamp's required coverage set (issue #5870).
 *
 * A change that regenerates mirrored files can exceed the review packet's file
 * limit, so the stamp must not demand review of files the base branch already
 * marks as generated or vendored. The marking is read from the merge base, so a
 * branch cannot exempt its own hand-written files.
 */

import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { prepareReviewPacket } from '../../src/review/packet.js';
import { resolveReviewBase } from '../../templates/hooks/lib/closest-base-ref.js';
import { receiptGateVerdict } from '../../templates/hooks/lib/review-receipt.js';
import { trustedEnvironment } from '../../templates/hooks/lib/safeword-cli.js';
import { reviewClaimContext } from '../../templates/hooks/lib/verify-stamp-claims.js';

function git(cwd: string, ...args: string[]): void {
  const result = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
}

/** Runs `work` with a `git` first on PATH that exits 128 for one subcommand. */
function withFailingGit<T>(subcommand: string, work: () => T): T {
  const realGit = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
  const shim = mkdtempSync(nodePath.join(tmpdir(), 'stamp-coverage-git-'));
  const shimGit = nodePath.join(shim, 'git');
  writeFileSync(
    shimGit,
    `#!/bin/sh\nfor arg in "$@"; do [ "$arg" = "${subcommand}" ] && exit 128; done\nexec "${realGit}" "$@"\n`,
  );
  chmodSync(shimGit, 0o755);
  const previousPath = process.env.PATH;
  process.env.PATH = `${shim}${nodePath.delimiter}${previousPath ?? ''}`;
  try {
    return work();
  } finally {
    process.env.PATH = previousPath;
    rmSync(shim, { recursive: true, force: true });
  }
}

function write(root: string, relative: string, content: string): void {
  const path = nodePath.join(root, relative);
  mkdirSync(nodePath.dirname(path), { recursive: true });
  writeFileSync(path, content);
}

function initRepo(root: string, attributes: string, files: Record<string, string>): void {
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.com');
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'commit.gpgsign', 'false');
  write(root, '.gitattributes', attributes);
  for (const [relative, content] of Object.entries(files)) write(root, relative, content);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base');
  git(root, 'checkout', '-q', '-b', 'work');
}

function commitAll(root: string, message: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', message);
}

/** The project's implement-phase coverage set, sorted for stable comparison. */
function coverageSet(projectDirectory: string): string[] {
  const files = reviewClaimContext(
    projectDirectory,
    nodePath.join(projectDirectory, '.project/tickets/T1'),
  ).implementationFiles;
  return [...(files ?? [])].toSorted((left, right) => left.localeCompare(right));
}

describe('implement-phase claim without a shared base', () => {
  it.each(['unrelated history', 'no default branch'])('names the missing base: %s', state => {
    const root = mkdtempSync(nodePath.join(tmpdir(), 'stamp-base-'));
    try {
      initRepo(root, '', { 'src/feature.ts': 'export const a = 1;\n' });
      if (state === 'unrelated history') git(root, 'checkout', '-q', '--orphan', 'other');
      else git(root, 'branch', '-q', '-D', 'main');
      write(root, 'src/feature.ts', 'export const a = 2;\n');
      commitAll(root, 'work');

      const ticketDirectory = nodePath.join(root, '.project/tickets/T1');
      const verdict = receiptGateVerdict(
        {
          ...reviewClaimContext(root, ticketDirectory),
          independence: 'cross-agent',
          phase: 'implement',
          ticketFolder: 'T1',
          projectDirectory: root,
          ticketDirectory,
        },
        {
          reviewId: 'b3f1c2d4-0000-4000-8000-000000000001',
          status: 'approved',
          kind: 'quality-review',
          targets: ['src/feature.ts'],
          independence: 'cross-agent',
        },
      );

      expect(verdict).toMatchObject({
        ok: false,
        reason: expect.stringContaining('Git cannot tell what this branch changed'),
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('implement-phase coverage set', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(nodePath.join(tmpdir(), 'stamp-coverage-'));
    initRepo(
      root,
      'mirror/** linguist-generated=true\nvendor/** linguist-vendored\nmirror/README.md -linguist-generated\n',
      {
        'src/feature.ts': 'export const a = 1;\n',
        'mirror/feature.js': 'export const a = 1;\n',
        'mirror/README.md': '# Mirror\n',
        'vendor/lib.js': 'module.exports = 1;\n',
      },
    );
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('counts committed and dirty work even when HEAD is the local default branch', () => {
    git(root, 'checkout', 'main');
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    write(root, 'committed.ts', 'export const committed = 1;');
    commitAll(root, 'local work');
    write(root, 'dirty.ts', 'export const dirty = 1;');
    expect(coverageSet(root)).toEqual(['committed.ts', 'dirty.ts']);
  });

  it('uses the upstream default in a fork even when origin contains the work', () => {
    git(root, 'update-ref', 'refs/remotes/upstream/trunk', 'HEAD');
    git(root, 'symbolic-ref', 'refs/remotes/upstream/HEAD', 'refs/remotes/upstream/trunk');
    write(root, 'committed.ts', 'local');
    commitAll(root, 'local work');
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    expect(coverageSet(root)).toEqual(['committed.ts']);
  });

  it('does not silently substitute a local base for an unfetched remote', () => {
    git(root, 'remote', 'add', 'origin', '../unfetched');
    expect(reviewClaimContext(root, root).missingBase).toBe(true);
  });

  it('rejects ambiguous remote defaults until the remote HEAD is known', () => {
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    write(root, 'committed.ts', 'local');
    commitAll(root, 'local work');
    git(root, 'update-ref', 'refs/remotes/origin/master', 'HEAD');
    expect(reviewClaimContext(root, root).missingBase).toBe(true);
    git(root, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
    expect(coverageSet(root)).toEqual(['committed.ts']);
  });

  it('does not use a local default to hide an unrelated remote history', () => {
    git(root, 'checkout', '--orphan', 'other');
    write(root, 'other', 'unrelated');
    commitAll(root, 'independent');
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(root, 'checkout', 'work');
    expect(reviewClaimContext(root, root).missingBase).toBe(true);
  });

  it('honors the configured PR base and never falls back when the ref disappears', () => {
    git(root, 'config', 'branch.work.gh-merge-base', 'release/v1');
    git(root, 'update-ref', 'refs/remotes/origin/release/v1', 'HEAD');
    write(root, 'work.ts', 'new work');
    commitAll(root, 'work');
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    expect(coverageSet(root)).toEqual(['work.ts']);
    git(root, 'update-ref', '-d', 'refs/remotes/origin/release/v1');
    expect(reviewClaimContext(root, root)).toMatchObject({
      missingBase: true,
      coverageError: expect.stringContaining('origin/release/v1'),
    });
  });

  it('uses the event commit on a release PR even when main already has the work', () => {
    const sha = spawnSync('git', ['-C', root, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
    }).stdout.trim();
    write(root, 'committed.ts', 'local');
    commitAll(root, 'work');
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const payload = nodePath.join(root, '.git', 'event.json');
    const send = (tip: string) => {
      writeFileSync(
        payload,
        JSON.stringify({
          pull_request: { base: { ref: 'release', repo: { full_name: 'org/project' }, sha: tip } },
        }),
      );
    };
    vi.stubEnv('GITHUB_ACTIONS', 'true');
    vi.stubEnv('GITHUB_BASE_REF', 'release');
    vi.stubEnv('GITHUB_REPOSITORY', 'org/project');
    vi.stubEnv('GITHUB_WORKSPACE', root);
    vi.stubEnv('GITHUB_EVENT_PATH', payload);
    try {
      send(sha);
      expect(coverageSet(root)).toEqual(['committed.ts']);
      expect(withFailingGit('--show-toplevel', () => resolveReviewBase(root))).toMatchObject({
        state: 'missing-ref',
        reason: expect.stringContaining('checkout'),
      });
      send('a'.repeat(40));
      expect(reviewClaimContext(root, root)).toMatchObject({
        missingBase: true,
        coverageError: expect.stringContaining('org/project/release'),
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('keeps a release target in nested and linked checkouts and refuses ambiguous matches', () => {
    const workspace = nodePath.join(root, 'workspace');
    const checkout = nodePath.join(workspace, 'source');
    mkdirSync(checkout, { recursive: true });
    initRepo(checkout, '', { 'base.ts': 'initial' });
    const head = (directory = checkout) =>
      spawnSync('git', ['-C', directory, 'rev-parse', 'HEAD'], {
        encoding: 'utf8',
      }).stdout.trim();
    const base = head();
    write(checkout, 'feature.ts', 'local');
    commitAll(checkout, 'feature');
    git(checkout, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const event = nodePath.join(workspace, 'event.json');
    writeFileSync(
      event,
      JSON.stringify({
        pull_request: { base: { ref: 'release', repo: { full_name: 'org/project' }, sha: base } },
      }),
    );
    vi.stubEnv('GITHUB_ACTIONS', 'true');
    vi.stubEnv('GITHUB_BASE_REF', 'release');
    vi.stubEnv('GITHUB_REPOSITORY', 'org/project');
    vi.stubEnv('GITHUB_WORKSPACE', workspace);
    vi.stubEnv('GITHUB_EVENT_PATH', event);
    try {
      vi.stubEnv('GITHUB_SHA', head());
      expect(coverageSet(checkout)).toEqual(['feature.ts']);
      expect(trustedEnvironment(checkout)).toMatchObject({
        GITHUB_SHA: head(),
        GITHUB_WORKSPACE: workspace,
        GITHUB_BASE_REF: 'release',
        GITHUB_EVENT_PATH: event,
      });
      for (const different of [base, undefined]) {
        vi.stubEnv('GITHUB_SHA', different);
        expect(resolveReviewBase(checkout)).toMatchObject({
          state: 'missing-ref',
          reason: expect.stringContaining('checkout'),
        });
      }
      const linked = nodePath.join(root, 'linked checkout');
      git(checkout, 'worktree', 'add', '--detach', linked, 'HEAD');
      vi.stubEnv('GITHUB_WORKSPACE', checkout);
      vi.stubEnv('GITHUB_SHA', head());
      expect(coverageSet(linked)).toEqual(['feature.ts']);

      vi.stubEnv('GITHUB_SHA', base);
      expect(resolveReviewBase(linked)).toMatchObject({ state: 'missing-ref' });
      expect(withFailingGit('worktree', () => resolveReviewBase(linked))).toMatchObject({
        state: 'missing-ref',
      });

      // An outer repository alone cannot establish which checkout owns the event.
      vi.stubEnv('GITHUB_WORKSPACE', root);
      expect(resolveReviewBase(checkout)).toMatchObject({ state: 'missing-ref' });
      vi.stubEnv('GITHUB_SHA', head(root));
      expect(resolveReviewBase(checkout)).toMatchObject({
        state: 'found',
        ref: 'refs/remotes/origin/main',
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('rejects a shallow checkout even if the visible commits appear to share a base', () => {
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const sha = spawnSync('git', ['-C', root, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
    }).stdout.trim();
    write(root, '.git/shallow', `${sha}\n`);
    expect(reviewClaimContext(root, root).missingBase).toBe(true);
  });

  it('requires a unique merge base in a criss-cross history', () => {
    const makeCommit = (...parents: string[]) => {
      const result = spawnSync(
        'git',
        [
          '-C',
          root,
          'commit-tree',
          'HEAD^{tree}',
          ...parents.flatMap(parent => ['-p', parent]),
          '-m',
          parents.join(','),
        ],
        { encoding: 'utf8' },
      );
      expect(result.status).toBe(0);
      return result.stdout.trim();
    };
    const left = makeCommit('main');
    const right = makeCommit('HEAD');
    git(root, 'update-ref', 'refs/remotes/origin/main', makeCommit(left, right));
    git(root, 'update-ref', 'HEAD', makeCommit(right, left));
    expect(reviewClaimContext(root, root).missingBase).toBe(true);
  });

  it('requires a remote target for detached work instead of trusting local main', () => {
    git(root, 'checkout', '--detach', 'main');
    expect(reviewClaimContext(root, root).missingBase).toBe(true);
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    write(root, 'work.ts', 'work');
    expect(coverageSet(root)).toEqual(['work.ts']);
  });

  it('cannot certify a local default branch against itself', () => {
    git(root, 'checkout', 'main');
    expect(reviewClaimContext(root, root).missingBase).toBe(true);
  });

  it('only accepts an empty base for an unborn repository', () => {
    const fresh = mkdtempSync(nodePath.join(tmpdir(), 'stamp-initial-'));
    try {
      git(fresh, 'init', '-q', '-b', 'main');
      write(fresh, 'new.ts', 'first file');
      git(fresh, 'add', 'new.ts');
      expect(coverageSet(fresh)).toEqual(['new.ts']);
      expect(resolveReviewBase(fresh).state).toBe('unborn');
      git(fresh, 'remote', 'add', 'origin', '../missing');
      expect(reviewClaimContext(fresh, fresh).missingBase).toBe(true);
    } finally {
      rmSync(fresh, { recursive: true, force: true });
    }
  });

  it.each(['staged', 'committed', 'sparse'])(
    'refuses a %s change when Git and the working copy disagree about deletion',
    state => {
      const file = 'src/feature.ts';
      if (state === 'sparse') {
        write(root, file, 'modified in Git');
        commitAll(root, 'modify tracked file');
        git(root, 'update-index', '--skip-worktree', file);
        rmSync(nodePath.join(root, file));
      } else {
        write(root, '.git/info/exclude', `${file}\n`);
        git(root, 'rm', '--cached', file);
        if (state === 'committed') commitAll(root, 'remove tracked file');
        write(root, file, 'ignored local copy');
      }
      const claim = reviewClaimContext(root, root);
      expect(claim.implementationFiles).toContain(file);
      expect(claim.unavailableFiles).toContain(file);
      expect(() => prepareReviewPacket(root, 'quality-review', [file])).toThrow(/Git.*working/i);
    },
  );

  it.each(['unstaged', 'staged', 'committed'])(
    'reviews a %s removal with its original bytes',
    state => {
      const original = 'src/feature.ts';
      const moved = 'src/moved.ts';
      rmSync(nodePath.join(root, original));
      write(root, moved, 'export const a = 1;\n');
      if (state !== 'unstaged') git(root, 'add', '-A');
      if (state === 'committed') commitAll(root, 'move');
      const packet = prepareReviewPacket(root, 'quality-review', [original, moved]);
      try {
        expect(packet.packet.logical_files[0]).toMatchObject({
          path: original,
          content: 'export const a = 1;\n',
          representation: { kind: 'git-deletion', base_mode: '100644' },
        });
        expect(packet.sourceChanged()).toBe(false);
        const ticketDirectory = nodePath.join(root, '.project/tickets/T1');
        const claim = {
          ...reviewClaimContext(root, ticketDirectory),
          ticketDirectory,
          projectDirectory: root,
          ticketFolder: 'T1',
          phase: 'implement',
          independence: 'cross-agent',
        };
        const receipt = {
          reviewId: 'test',
          reviewBase: claim.reviewBase,
          kind: 'quality-review',
          status: 'approved',
          independence: 'cross-agent',
          targets: [original, moved],
        };
        expect(receiptGateVerdict(claim, receipt).ok).toBe(false);
        const approved = { ...receipt, removedTargets: [original] };
        expect(receiptGateVerdict(claim, { ...approved, targets: [original] }).ok).toBe(false);
        expect(receiptGateVerdict(claim, approved)).toEqual({ ok: true });
        write(root, original, 'export const a = 1;\n');
        expect(packet.sourceChanged()).toBe(true);
      } finally {
        packet.cleanup();
      }
    },
  );

  it.each([
    ['committed', 'src/Feature.ts'],
    ['committed', 'src/feature.ts/index.ts'],
    ['committed', 'src'],
    ['unstaged', 'src/feature.ts/index.ts'],
  ])(
    'keeps the removed text distinct when a %s move reuses the original path as %s',
    (state, moved) => {
      const original = 'src/feature.ts';
      if (state === 'committed') git(root, 'rm', original);
      else rmSync(nodePath.join(root, original));
      write(root, moved, 'export const a = 2;\n');
      if (state === 'committed') commitAll(root, 'replace file');
      const review = prepareReviewPacket(root, 'quality-review', [moved, original]);
      try {
        expect(review.packet.logical_files).toMatchObject([
          { path: moved, content: 'export const a = 2;\n' },
          {
            path: original,
            content: 'export const a = 1;\n',
            representation: { kind: 'git-deletion' },
          },
        ]);
        expect(review.snapshotChanged()).toBe(false);
        expect(review.sourceChanged()).toBe(false);
        expect(reviewClaimContext(root, root).removedFiles).toContain(original);
        rmSync(nodePath.join(root, moved));
        rmSync(nodePath.join(root, original), { recursive: true, force: true });
        write(root, original, 'export const a = 1;\n');
        expect(review.sourceChanged()).toBe(true);
      } finally {
        review.cleanup();
      }
    },
  );

  it('does not synthesize a removal for a typo, a context path or a binary file', () => {
    write(root, 'binary', 'A\0B');
    commitAll(root, 'binary');
    git(root, 'branch', '-f', 'main', 'HEAD');
    git(root, 'rm', 'binary', 'src/feature.ts');
    expect(() => prepareReviewPacket(root, 'quality-review', ['binary'])).toThrow();
    expect(() => prepareReviewPacket(root, 'quality-review', ['src/missing.ts'])).toThrow();
    expect(() =>
      prepareReviewPacket(root, 'quality-review', ['mirror/README.md'], ['src/feature.ts']),
    ).toThrow();
  });

  it.each(['staged', 'deleted', 'enumeration'])(
    'refuses incomplete %s proof even when the path is listed',
    kind => {
      const file = 'src/feature.ts';
      write(root, file, 'staged value');
      git(root, 'add', file);
      if (kind === 'staged') write(root, file, 'another version');
      else if (kind === 'deleted') rmSync(nodePath.join(root, file));
      const ticketDirectory = nodePath.join(root, '.project/tickets/T1');
      const claim =
        kind === 'enumeration'
          ? withFailingGit('ls-files', () => reviewClaimContext(root, ticketDirectory))
          : reviewClaimContext(root, ticketDirectory);
      const result = receiptGateVerdict(
        {
          ...claim,
          phase: 'implement',
          projectDirectory: root,
          ticketDirectory,
          ticketFolder: 'T1',
          independence: 'cross-agent',
        },
        {
          reviewId: 'review-id',
          reviewBase: claim.reviewBase,
          status: 'approved',
          kind: 'quality-review',
          targets: [file],
          independence: 'cross-agent',
        },
      );
      expect(result).toMatchObject({
        ok: false,
        reason: expect.stringContaining(kind === 'enumeration' ? 'enumerate' : file),
      });
    },
  );

  it('leaves out files the merge base marks generated or vendored', () => {
    write(root, 'src/feature.ts', 'export const a = 2;\n');
    write(root, 'mirror/feature.js', 'export const a = 2;\n');
    write(root, 'mirror/README.md', '# Mirror v2\n');
    write(root, 'vendor/lib.js', 'module.exports = 2;\n');
    write(root, 'mirror/new.js', 'export {};\n');
    commitAll(root, 'work');

    expect(coverageSet(root)).toEqual(['mirror/README.md', 'src/feature.ts']);
  });

  it('keeps the source side of a rename into a base-marked folder', () => {
    git(root, 'mv', 'src/feature.ts', 'mirror/moved.ts');
    write(root, 'src/other.ts', 'export const b = 1;\n');
    commitAll(root, 'move into mirror');

    expect(coverageSet(root)).toEqual(['src/feature.ts', 'src/other.ts']);
  });

  it('keeps a staged edit that the working tree reverts', () => {
    write(root, 'src/feature.ts', 'export const a = 2;\n');
    git(root, 'add', 'src/feature.ts');
    write(root, 'src/feature.ts', 'export const a = 1;\n');
    write(root, 'src/other.ts', 'export const b = 1;\n');

    expect(coverageSet(root)).toEqual(['src/feature.ts', 'src/other.ts']);
  });

  it('still requires a file the branch marks generated in its own .gitattributes', () => {
    write(root, 'src/feature.ts', 'export const a = 2;\n');
    write(root, '.gitattributes', 'src/** linguist-generated=true\n');
    commitAll(root, 'self-exempt');

    expect(coverageSet(root)).toEqual(['.gitattributes', 'src/feature.ts']);
  });

  it('still requires a file marked generated only in .git/info/attributes', () => {
    write(root, 'src/feature.ts', 'export const a = 2;\n');
    commitAll(root, 'work');
    write(root, '.git/info/attributes', 'src/** linguist-generated=true\n');

    expect(coverageSet(root)).toEqual(['src/feature.ts']);
  });

  // Without the injected failure the mirror file would be exempt, so a pass
  // proves both that the failure happened and that it exempted nothing.
  it.each(['check-attr', 'init'])(
    'exempts nothing when the attribute read fails at git %s',
    failingCommand => {
      write(root, 'src/feature.ts', 'export const a = 2;\n');
      write(root, 'mirror/feature.js', 'export const a = 2;\n');
      commitAll(root, 'work');
      const files = withFailingGit(failingCommand, () => coverageSet(root));

      expect(files).toEqual(['mirror/feature.js', 'src/feature.ts']);
    },
  );
});

describe('implement-phase coverage set for a project in a repository subfolder', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(nodePath.join(tmpdir(), 'stamp-coverage-sub-'));
    initRepo(root, 'app/mirror/** linguist-generated=true\n', {
      'app/src/feature.ts': 'export const a = 1;\n',
      'app/mirror/feature.js': 'export const a = 1;\n',
      'other/outside.ts': 'export const c = 1;\n',
    });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('exempts base-marked files under the project and reports project-relative paths', () => {
    write(root, 'app/src/feature.ts', 'export const a = 2;\n');
    write(root, 'app/mirror/feature.js', 'export const a = 2;\n');
    write(root, 'other/outside.ts', 'export const c = 2;\n');
    commitAll(root, 'work');
    write(root, 'app/src/untracked.ts', 'export const d = 1;\n');

    expect(coverageSet(nodePath.join(root, 'app'))).toEqual(['src/feature.ts', 'src/untracked.ts']);
  });
});
