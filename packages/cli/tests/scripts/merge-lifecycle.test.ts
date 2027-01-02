import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { expect, it, onTestFinished } from 'vitest';

import { mergedManifest, verifyReport } from '../../scripts/lib/merge-lifecycle.js';

const manifest = {
  originMainCommit: 'base',
  templatesSha256: 'left',
  fixtures: { install: 'expected' },
};
const right = { ...manifest, templatesSha256: 'right' };

it('replaces only the template digest in either order', () => {
  for (const [a, b] of [
    [manifest, right],
    [right, manifest],
  ] as const) {
    expect(mergedManifest(a, b, 'combined')).toEqual({ ...manifest, templatesSha256: 'combined' });
  }
});

const disagreements: Record<string, string>[] = [{}, { install: 'changed' }];
it.each(disagreements)('rejects missing or different expectations %j', fixtures => {
  expect(() => mergedManifest(manifest, { ...right, fixtures }, 'combined')).toThrow(
    'install.json',
  );
});

const passed = { title: 'renamed test', meta: { fixture: 'install' }, status: 'passed' };
it('requires a passing assertion for every fixture and no skipped checks', () => {
  const report = (assertionResults: (typeof passed)[]) => ({
    success: true,
    testResults: [{ assertionResults }],
  });
  expect(() => {
    verifyReport(report([passed]), manifest.fixtures);
  }).not.toThrow();
  expect(() => {
    verifyReport(report([]), manifest.fixtures);
  }).toThrow('install.json');
  for (const status of ['pending', 'failed']) {
    expect(() => {
      verifyReport(report([passed, { ...passed, title: 'other', status }]), manifest.fixtures);
    }).toThrow('other');
  }
});

it('leaves Git conflicts intact when source, expectations or catalogue verification need attention', () => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'merge-lifecycle-'));
  onTestFinished(() => {
    rmSync(cwd, { recursive: true, force: true });
  });
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const write = (file: string, content: string) => {
    mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    writeFileSync(path.join(cwd, file), content);
  };
  const fixtures = 'packages/cli/tests/fixtures/lifecycle-origin-main';
  const file = path.join(fixtures, 'manifest.json');
  const catalogue = 'packages/cli/src/claude-plugin/historical-catalogue.generated.ts';
  const source = 'packages/cli/templates/source.md';
  const inputs = ['packages/cli/src/schema.ts', 'packages/cli/src/templates/config.ts'];
  for (const input of inputs) write(input, 'committed');
  git('init', '-q');
  git('config', '--local', 'user.name', 'Tester');
  git('config', '--local', 'user.email', 'test@example.org');
  write(path.join(fixtures, 'install.json'), 'expected');
  write('packages/cli/scripts/generate-claude-historical-catalogue.ts', '// skipped');
  function commit(side: string) {
    write(source, side);
    write(file, JSON.stringify({ ...manifest, templatesSha256: side }));
    write(catalogue, 'current\n  releases: {}\n');
    git('add', '.');
    git('commit', '--no-gpg-sign', '-qm', side);
    return git('rev-parse', 'HEAD');
  }
  const base = commit('base');
  const left = commit('left');
  git('checkout', '-q', '--detach', base);
  commit('right');
  expect(() => git('merge', '--no-commit', left)).toThrow();
  expect(git('diff', '--name-only', '--diff-filter=U').split('\n')).toEqual(
    expect.arrayContaining([source, file]),
  );
  const read = (name: string) => readFileSync(path.join(cwd, name), 'utf8');

  function refuse(reason: string) {
    const before = [read(file), read(catalogue)];
    const result = spawnSync(
      'bun',
      [path.resolve(import.meta.dirname, '../../scripts/recover-template-merge.ts')],
      { cwd, encoding: 'utf8' },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(reason);
    expect([read(file), read(catalogue)]).toEqual(before);
    expect(git('diff', '--name-only', '--diff-filter=U')).toContain(file);
  }
  refuse(source);
  write(source, 'resolved');
  git('add', source);
  write(path.join(fixtures, 'install.json'), 'changed');
  refuse('install.json');
  write(path.join(fixtures, 'install.json'), 'expected');
  write('packages/cli/templates/local-only.md', 'extra');
  refuse('local-only.md');
  rmSync(path.join(cwd, 'packages/cli/templates/local-only.md'));
  write(source, 'unstaged');
  refuse(source);
  write(source, 'resolved');
  for (const input of inputs) {
    write(input, 'unstaged');
    refuse(input);
    write(input, 'committed');
  }
  const original = read(catalogue);
  write(catalogue, 'local change');
  refuse('local edits');
  write(catalogue, original);
  write('unrelated.md', 'keep me');
  refuse('Catalogue check');
  expect(read('unrelated.md')).toBe('keep me');
  git('merge', '--abort');
  expect(() => git('cherry-pick', left)).toThrow();
  refuse('git merge');
  git('cherry-pick', '--abort');
  const result = spawnSync(
    'bun',
    [path.resolve(import.meta.dirname, '../../scripts/recover-template-merge.ts')],
    { cwd, encoding: 'utf8' },
  );
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('git merge');
  expect(result.stderr).not.toContain('MERGE_HEAD');
});
