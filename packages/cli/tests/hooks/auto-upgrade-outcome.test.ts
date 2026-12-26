/**
 * An automatic upgrade is kept when the project was updated, and undone when it
 * was not (F5MYF7). The install command also exits non-zero when only an agent
 * plugin needs a reload (2) or its host is not installed (1).
 */

import { execFileSync } from 'node:child_process';
import nodePath from 'node:path';
import process from 'node:process';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createResult, exitStatusFor, renderJsonResult } from '../../src/cli-protocol/result.js';
import { runAutoUpgrade } from '../../templates/hooks/lib/auto-upgrade.js';
import {
  createTemporaryDirectory,
  initGitRepo,
  readTestFile,
  removeTemporaryDirectory,
  writeTestFile,
} from '../helpers';

const DAY_MS = 24 * 60 * 60 * 1000;

type InstallResult = Parameters<typeof createResult>[0];

const RELOAD_CLAUDE: InstallResult = {
  state: 'action_required',
  changed: true,
  nextActions: [{ command: '/reload-plugins', mutates: false, requiresHuman: true }],
  data: {
    surfaces: [
      { name: 'project', selected: true, state: 'changed' },
      { name: 'claude', selected: true, state: 'action_required' },
    ],
  },
};
const CODEX_NOT_INSTALLED: InstallResult = {
  state: 'failed',
  changed: true,
  data: {
    surfaces: [
      { name: 'project', selected: true, state: 'changed' },
      { name: 'codex', selected: true, state: 'failed' },
    ],
  },
};
const PROJECT_FAILED: InstallResult = {
  state: 'failed',
  changed: true,
  data: { surfaces: [{ name: 'project', selected: true, state: 'failed' }] },
};
const STOPPED_BEFORE_PROJECT: InstallResult = {
  state: 'action_required',
  data: { surfaces: [{ name: 'project', selected: false }] },
};

describe('auto-upgrade outcome (F5MYF7)', () => {
  let root: string;
  let project: string;

  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: project, encoding: 'utf8' }).trim();

  beforeEach(() => {
    root = createTemporaryDirectory();
    project = nodePath.join(root, 'project');
    writeTestFile(project, '.gitignore', '.safeword/.update-cache.json\n');
    writeTestFile(project, '.safeword/version', '1.0.0\n');
    initGitRepo(project);
    git('add', '-A');
    git('commit', '-qm', 'installed 1.0.0');
  });

  afterEach(() => {
    removeTemporaryDirectory(root);
  });

  /** Run the updater against a `bunx` that writes the new version, then reports `result`. */
  async function upgradeReporting(result: InstallResult) {
    const report = createResult(result);
    writeTestFile(root, 'report.json', renderJsonResult(report));
    writeTestFile(
      root,
      'bin/bunx',
      `#!/bin/sh
echo 1.1.0 > .safeword/version
echo new > .safeword/new-file
cat '${root}/report.json'
exit ${exitStatusFor(report)}
`,
    );
    execFileSync('chmod', ['+x', nodePath.join(root, 'bin/bunx')]);
    const now = Date.now();
    return runAutoUpgrade({
      projectDir: project,
      filterSafewordFiles: (changed, untracked) =>
        [...changed, ...untracked].filter(file => file.startsWith('.safeword/')),
      env: { PATH: `${root}/bin:${process.env.PATH}` },
      now: () => now,
      fetchLatestFromNpm: () =>
        Promise.resolve({ latestVersion: '1.1.0', publishedAt: now - 30 * DAY_MS, checkedAt: now }),
    });
  }

  it.each([
    {
      name: 'Claude still needs a reload (exit 2)',
      result: RELOAD_CLAUDE,
      message: 'Auto-upgraded v1.0.0 → v1.1.0. Next: /reload-plugins',
    },
    {
      name: 'Codex is not installed (exit 1)',
      result: CODEX_NOT_INSTALLED,
      message: 'Auto-upgraded v1.0.0 → v1.1.0',
    },
  ])('keeps and commits a project update when $name', async ({ result, message }) => {
    const outcome = await upgradeReporting(result);

    expect(outcome).toEqual({ kind: 'applied', message });
    expect(git('show', 'HEAD:.safeword/version')).toBe('1.1.0');
    expect(git('log', '-1', '--format=%s')).toBe('chore: safeword auto-upgrade v1.0.0 → v1.1.0');
    expect(git('status', '--porcelain')).toBe('');
    expect(readTestFile(project, '.safeword/.update-cache.json')).not.toContain('failedAttempts');
  });

  it.each([
    { name: 'the project update failed (exit 1)', result: PROJECT_FAILED },
    { name: 'the command stopped before the project (exit 2)', result: STOPPED_BEFORE_PROJECT },
  ])('undoes the upgrade and counts a failure when $name', async ({ result }) => {
    const outcome = await upgradeReporting(result);

    expect(outcome.kind).toBe('skipped');
    expect(git('log', '-1', '--format=%s')).toBe('installed 1.0.0');
    expect(readTestFile(project, '.safeword/version')).toBe('1.0.0\n');
    expect(git('status', '--porcelain')).toBe('');
    expect(JSON.parse(readTestFile(project, '.safeword/.update-cache.json'))).toMatchObject({
      failedVersion: '1.1.0',
      failedAttempts: 1,
    });
  });
});
