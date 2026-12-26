import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runAutoUpgrade } from '../../templates/hooks/lib/auto-upgrade.js';
import { createTemporaryDirectory, initGitRepo, removeTemporaryDirectory } from '../helpers';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('auto-upgrade project (#5467)', () => {
  let root: string;
  let launch: string;
  let worktree: string;

  beforeEach(() => {
    root = createTemporaryDirectory();
    launch = nodePath.join(root, 'launch');
    worktree = nodePath.join(root, 'worktree');
    mkdirSync(nodePath.join(launch, '.safeword'), { recursive: true });
    mkdirSync(nodePath.join(worktree, '.safeword'), { recursive: true });
    writeFileSync(nodePath.join(worktree, '.safeword', 'version'), '1.0.0\n');
  });

  afterEach(() => {
    removeTemporaryDirectory(root);
  });

  it('checks the resolved worktree and shares release metadata outside both projects', async () => {
    writeFileSync(nodePath.join(launch, '.safeword/version'), '1.1.0');
    const now = Date.now();
    const fetchLatestFromNpm = vi.fn(() =>
      Promise.resolve({ latestVersion: '1.1.0', publishedAt: now - 30 * DAY_MS, checkedAt: now }),
    );
    const options = {
      env: { CLAUDE_PROJECT_DIR: launch, XDG_CACHE_HOME: nodePath.join(root, 'cache') },
      now: () => now,
      fetchLatestFromNpm,
    };
    expect(await runAutoUpgrade({ ...options, projectDir: worktree })).toMatchObject({
      kind: 'notify',
      message: expect.stringContaining('v1.1.0 available'),
    });
    expect(await runAutoUpgrade({ ...options, projectDir: launch })).toMatchObject({
      kind: 'skipped',
      reason: 'latest is not newer',
    });
    expect(fetchLatestFromNpm).toHaveBeenCalledOnce();
    for (const project of [worktree, launch]) {
      expect(readdirSync(nodePath.join(project, '.safeword'))).toEqual(['version']);
    }
  });

  it('announces each eligible release once per project, even after cache refresh', async () => {
    writeFileSync(nodePath.join(launch, '.safeword/version'), '1.0.0');
    let now = Date.now();
    let latestVersion = '1.0.1';
    const options = {
      env: { XDG_CACHE_HOME: nodePath.join(root, 'cache') },
      now: () => now,
      fetchLatestFromNpm: () =>
        Promise.resolve({ latestVersion, checkedAt: now, publishedAt: now - 2 * DAY_MS }),
    };
    const check = (projectDirectory: string) =>
      runAutoUpgrade({ ...options, projectDir: projectDirectory });
    const concurrent = await Promise.all([check(launch), check(launch)]);
    expect(concurrent.map(result => result.kind).toSorted((a, b) => a.localeCompare(b))).toEqual([
      'notify',
      'skipped',
    ]);
    await expect(check(worktree)).resolves.toMatchObject({ kind: 'notify' });
    now += DAY_MS;
    for (const project of [launch, worktree]) {
      await expect(check(project)).resolves.toMatchObject({
        kind: 'skipped',
        reason: 'release already announced',
      });
    }
    latestVersion = '1.0.2';
    now += DAY_MS;
    await expect(check(worktree)).resolves.toMatchObject({ kind: 'notify' });
    await expect(check(worktree)).resolves.toMatchObject({ kind: 'skipped' });
    options.env.XDG_CACHE_HOME = nodePath.join(root, 'another-user');
    await expect(check(launch)).resolves.toMatchObject({ kind: 'notify' });
  });

  it('shares one release notice between a repository and its Git worktrees', async () => {
    initGitRepo(launch);
    writeFileSync(nodePath.join(launch, '.safeword/version'), '1.0.0');
    const linked = nodePath.join(root, 'linked');
    for (const args of [
      ['add', '.'],
      ['commit', '-m', 'initial'],
      ['worktree', 'add', linked],
    ]) {
      execFileSync('git', args, { cwd: launch, stdio: 'pipe' });
    }
    const now = Date.now();
    const check = (projectDirectory: string) =>
      runAutoUpgrade({
        projectDir: projectDirectory,
        env: { XDG_CACHE_HOME: nodePath.join(root, 'cache') },
        now: () => now,
        fetchLatestFromNpm: () =>
          Promise.resolve({
            latestVersion: '1.0.1',
            checkedAt: now,
            publishedAt: now - 2 * DAY_MS,
          }),
      });
    await expect(check(linked)).resolves.toMatchObject({ kind: 'notify' });
    await expect(check(launch)).resolves.toMatchObject({ reason: 'release already announced' });
  });

  it('reads the version from package.json when the project keeps no version file', async () => {
    rmSync(nodePath.join(worktree, '.safeword/version'));
    writeFileSync(
      nodePath.join(worktree, 'package.json'),
      '{"devDependencies":{"safeword":"^1.0.0"}}\n',
    );
    const now = Date.now();
    const check = (latestVersion: string) =>
      runAutoUpgrade({
        projectDir: worktree,
        env: { XDG_CACHE_HOME: nodePath.join(root, latestVersion) },
        now: () => now,
        fetchLatestFromNpm: () =>
          Promise.resolve({ latestVersion, publishedAt: now - 30 * DAY_MS, checkedAt: now }),
      });

    expect(await check('1.1.0')).toMatchObject({ kind: 'notify' });
    expect(await check('1.0.0')).toMatchObject({ reason: 'latest is not newer' });
  });

  it('respects project and environment opt-outs before checking for updates', async () => {
    const fetchLatestFromNpm = vi.fn(() => Promise.resolve(undefined));
    const options = { projectDir: worktree, fetchLatestFromNpm };
    for (const env of [{ CI: '1' }, { SAFEWORD_NO_AUTO_UPGRADE: '1' }]) {
      expect(await runAutoUpgrade({ ...options, env })).toMatchObject({ kind: 'skipped' });
    }
    writeFileSync(
      nodePath.join(worktree, '.safeword/config.json'),
      JSON.stringify({ autoUpgrade: false }),
    );
    expect(await runAutoUpgrade({ ...options, env: {} })).toMatchObject({ kind: 'skipped' });
    expect(fetchLatestFromNpm).not.toHaveBeenCalled();
  });
});
