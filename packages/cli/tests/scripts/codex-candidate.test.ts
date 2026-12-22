import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { expect, it, onTestFinished } from 'vitest';

import { buildCodexCandidate } from '../../scripts/lib/plugin-candidate.js';
import { assertMatchingTree } from '../helpers/codex-plugin-package.js';
import { createContractRepoFixture } from '../helpers/contract-repo-fixture.js';

it('exercises independent runtime and skill changes while both marketplace trees stay released', () => {
  const repo = createContractRepoFixture({ generated: false });
  const temporary = path.dirname(repo);
  onTestFinished(() => {
    rmSync(temporary, { recursive: true, force: true });
  });
  const cli = path.join(repo, 'packages/cli');
  const source = path.join(cli, 'src/cli.ts');
  const original = readFileSync(source, 'utf8');
  const run = (plugin: string) =>
    execFileSync('bun', ['--no-env-file', 'runtime/cli.js', '--version'], {
      cwd: plugin,
      encoding: 'utf8',
    });
  const skill = 'skills/explain/SKILL.md';
  const readSkill = (root: string) => readFileSync(path.join(root, skill), 'utf8');
  writeFileSync(
    source,
    original.replace('await runCli', "console.log('runtime change');\nawait runCli"),
  );
  const first = buildCodexCandidate(repo, cli);
  expect(run(first)).toContain('runtime change');
  expect(readSkill(first)).not.toContain('independent skill change');

  writeFileSync(source, original);
  appendFileSync(path.join(cli, 'templates', skill), '\nindependent skill change\n');
  const second = buildCodexCandidate(temporary, cli);
  expect(readSkill(second)).toContain('independent skill change');
  expect(run(second)).not.toContain('runtime change');
  for (const release of ['plugin', 'packages/cli/codex-plugin']) {
    assertMatchingTree(
      path.resolve(import.meta.dirname, '../../../..', release),
      path.join(repo, release),
    );
  }
}, 60_000);
