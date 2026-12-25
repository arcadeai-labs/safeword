import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { expect, it, onTestFinished } from 'vitest';

import { snapshotMode } from '../../scripts/lib/plugin-snapshot.js';

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'claude-snapshot-'));
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true });
  });
  function git(...args: string[]) {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  }
  function write(file: string, content: string) {
    writeFileSync(path.join(root, file), content);
  }

  git('init', '-q');
  mkdirSync(path.join(root, 'plugin'));
  mkdirSync(path.join(root, 'packages/cli'), { recursive: true });
  write('packages/cli/package.json', '{"version":"1.0.0"}');
  write('plugin/identity.json', 'old');
  git('add', '.');
  git('-c', 'user.name=Tester', '-c', 'user.email=test@example.org', 'commit', '-qm', 'base');
  return { root, git, write };
}

it('keeps a release snapshot when source or authored documentation changes', () => {
  const { root, write } = fixture();
  write('plugin/README.md', 'new docs');
  write('packages/cli/package.json', '{"version":"1.0.0","description":"updated"}');
  expect(snapshotMode(root, 'HEAD')).toBe('candidate');
});
it('rejects a committed bundle change on a feature PR even with a clean checkout', () => {
  const { root, git, write } = fixture();
  const base = git('rev-parse', 'HEAD');
  write('plugin/identity.json', 'changed');
  git('-c', 'user.name=Tester', '-c', 'user.email=test@example.org', 'commit', '-qam', 'drift');
  expect(() => snapshotMode(root, base)).toThrow(/plugin.*version/u);
});
it('requires a fresh release snapshot as soon as the version changes', () => {
  const { root, write } = fixture();
  write('packages/cli/package.json', '{"version":"1.0.1"}');
  expect(snapshotMode(root, 'HEAD')).toBe('release');
});
it('fails when a generated file is removed', () => {
  const { root } = fixture();
  rmSync(path.join(root, 'plugin/identity.json'));
  expect(() => snapshotMode(root, 'HEAD')).toThrow(/plugin.*version/u);
});
it('rejects a new untracked plugin file', () => {
  const { root, write } = fixture();
  write('plugin/extra', 'unexpected');
  expect(() => snapshotMode(root, 'HEAD')).toThrow(/plugin.*version/u);
});
it('does not silently accept an unavailable comparison commit', () => {
  const { root } = fixture();
  expect(() => snapshotMode(root, 'a'.repeat(40))).toThrow();
});

function driftedRelease() {
  const fixtureState = fixture();
  const { git, write } = fixtureState;
  git('tag', 'v1.0.0');
  write('plugin/identity.json', 'drift');
  write('plugin/extra', 'extra');
  git('add', 'plugin');
  git('-c', 'user.name=Tester', '-c', 'user.email=test@example.org', 'commit', '-qm', 'drift');
  return { ...fixtureState, base: git('rev-parse', 'HEAD') };
}

it('allows restoring the exact tagged plugin locally and in a clean CI checkout', () => {
  const { root, git, base } = driftedRelease();
  git('restore', '--source=refs/tags/v1.0.0', '--staged', '--worktree', '--', 'plugin');
  expect(snapshotMode(root, 'HEAD')).toBe('candidate');
  git('-c', 'user.name=Tester', '-c', 'user.email=test@example.org', 'commit', '-qm', 'repair');
  expect(snapshotMode(root, base)).toBe('candidate');
});

it('rejects partial restores and untracked additions even with a matching tag', () => {
  const { root, git, write, base } = driftedRelease();
  write('plugin/identity.json', 'old');
  expect(() => snapshotMode(root, base)).toThrow(/plugin.*version/u);
  git('restore', '--source=refs/tags/v1.0.0', '--staged', '--worktree', '--', 'plugin');
  write('plugin/extra', 'unexpected');
  expect(() => snapshotMode(root, base)).toThrow(/plugin.*version/u);
});

it('does not trust a tag on a commit outside the comparison base history', () => {
  const { root, git, write } = fixture();
  const base = git('rev-parse', 'HEAD');
  write('plugin/identity.json', 'branch-only');
  git('-c', 'user.name=Tester', '-c', 'user.email=test@example.org', 'commit', '-qam', 'branch');
  git('tag', 'v1.0.0');
  expect(() => snapshotMode(root, base)).toThrow(/plugin.*version/u);
});

it('rejects a matching tag name when its manifest belongs to another version', () => {
  const { root, git, write } = fixture();
  git('tag', 'v1.0.1');
  write('packages/cli/package.json', '{"version":"1.0.1"}');
  write('plugin/identity.json', 'newer');
  git('-c', 'user.name=Tester', '-c', 'user.email=test@example.org', 'commit', '-qam', 'newer');
  write('plugin/identity.json', 'old');
  expect(() => snapshotMode(root, 'HEAD')).toThrow(/plugin.*version/u);
});

it('rejects partial Codex repairs and accepts the complete tagged marketplace tree', () => {
  const { root, git, write } = fixture();
  const plugin = 'packages/cli/codex-plugin';
  mkdirSync(path.join(root, plugin));
  write(`${plugin}/cli.js`, 'released');
  git('add', plugin);
  const commit = () =>
    git('-c', 'user.name=Tester', '-c', 'user.email=test@example.org', 'commit', '-qam', 'codex');
  commit();
  git('tag', 'v1.0.0');
  write(`${plugin}/cli.js`, 'drift');
  write(`${plugin}/extra`, 'drift');
  git('add', plugin);
  commit();
  expect(() => snapshotMode(root, git('rev-parse', 'v1.0.0'))).toThrow(/version/u);
  write(`${plugin}/cli.js`, 'released');
  expect(() => snapshotMode(root, 'HEAD')).toThrow(/version/u);
  rmSync(path.join(root, plugin, 'extra'));
  expect(snapshotMode(root, 'HEAD')).toBe('candidate');
  write(`${plugin}/untracked`, 'drift');
  expect(() => snapshotMode(root, 'HEAD')).toThrow(/untracked/u);
});
