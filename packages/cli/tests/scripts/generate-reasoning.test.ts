import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, expect, it } from 'vitest';
import { parse } from 'yaml';

import { reasoningTemplates } from '../../scripts/generate-reasoning.js';

const cli = nodePath.resolve(import.meta.dirname, '../..');
const snapshot = nodePath.resolve(cli, '../../vendor/arcade-reasoning');
const scratch: string[] = [];

function isolatedInputs() {
  const root = mkdtempSync(nodePath.join(tmpdir(), 'reasoning-'));
  scratch.push(root);
  const copy = nodePath.join(root, 'packages/cli');
  const source = nodePath.join(root, 'vendor/arcade-reasoning');
  cpSync(snapshot, source, { recursive: true });
  cpSync(nodePath.join(cli, 'reasoning'), nodePath.join(copy, 'reasoning'), { recursive: true });
  return { copy, source };
}

afterEach(() => {
  for (const root of scratch.splice(0)) rmSync(root, { recursive: true, force: true });
});

it('generates both existing skill identities offline with their local metadata and one shared body', () => {
  const { copy, source } = isolatedInputs();
  const outputs = reasoningTemplates(copy);
  for (const [upstream, local] of [
    ['figure-it-out', 'figure-it-out'],
    ['find-blind-spots', 'scope-discovery'],
  ] as const) {
    const path = nodePath.join('templates/skills', local, 'SKILL.md');
    const output = outputs.find(item => item.outputPath === nodePath.join(copy, path));
    const text = readFileSync(nodePath.join(source, `${upstream}.md`), 'utf8');
    const shared = text.slice(text.indexOf('# '));
    expect(output?.content).toBe(readFileSync(nodePath.join(cli, path), 'utf8'));
    expect(output?.content.startsWith(`---\nname: ${local}\n`)).toBe(true);
    expect(output?.content.split(shared)).toHaveLength(2);
    expect(output?.content).not.toContain('<!-- arcade-reasoning -->');
  }
});

it('keeps an engineering edit local to its corresponding skill', () => {
  const { copy } = isolatedInputs();
  const before = reasoningTemplates(copy);
  const path = nodePath.join(copy, 'reasoning/scope-discovery.md');
  writeFileSync(path, `${readFileSync(path, 'utf8')}\nExtra check.\n`);
  const after = reasoningTemplates(copy);
  expect(after[0]).toEqual(before[0]);
  expect(after[1]?.content).toBe(`${before[1]?.content}\nExtra check.\n`);
});

it('rejects changed source bytes even if the release version is unchanged', () => {
  const { copy, source } = isolatedInputs();
  writeFileSync(nodePath.join(source, 'find-blind-spots.md'), 'unexpected');
  expect(() => reasoningTemplates(copy)).toThrow('Unexpected content for find-blind-spots');
});

it('fails closed if an extension omits or duplicates the insertion point', () => {
  const { copy } = isolatedInputs();
  const path = nodePath.join(copy, 'reasoning/figure-it-out.md');
  const original = readFileSync(path, 'utf8');
  for (const replacement of ['', '<!-- arcade-reasoning -->'.repeat(2)]) {
    writeFileSync(
      path,
      original.replace('<!-- arcade-reasoning -->', () => replacement),
    );
    expect(() => reasoningTemplates(copy)).toThrow('Expected one shared body');
  }
});

function runGenerator(copy: string, ...arguments_: string[]) {
  const script = nodePath.join(copy, 'scripts/generate-reasoning.ts');
  cpSync(nodePath.join(cli, 'scripts/generate-reasoning.ts'), script);
  cpSync(
    nodePath.join(cli, 'scripts/lib/reconcile-generated-file.ts'),
    nodePath.join(copy, 'scripts/lib/reconcile-generated-file.ts'),
  );
  return spawnSync('bun', [script, ...arguments_], { encoding: 'utf8' });
}

it('fails the check on a stale template without changing it, then passes once regenerated', () => {
  const { copy } = isolatedInputs();
  expect(runGenerator(copy).status).toBe(0);
  const template = nodePath.join(copy, 'templates/skills/figure-it-out/SKILL.md');
  writeFileSync(template, 'edited by hand');

  const stale = runGenerator(copy, '--check');
  expect(stale.status).not.toBe(0);
  expect(stale.stderr).toContain('is stale');
  expect(readFileSync(template, 'utf8')).toBe('edited by hand');

  expect(runGenerator(copy).status).toBe(0);
  expect(runGenerator(copy, '--check').status).toBe(0);
});

it('stops the package build on a stale template before bundling', () => {
  const { copy } = isolatedInputs();
  expect(runGenerator(copy).status).toBe(0);
  const bin = nodePath.join(copy, 'bin');
  mkdirSync(bin);
  writeFileSync(nodePath.join(bin, 'tsup'), '#!/bin/sh\ntouch bundled\n');
  chmodSync(nodePath.join(bin, 'tsup'), 0o755);
  const { scripts } = JSON.parse(readFileSync(nodePath.join(cli, 'package.json'), 'utf8')) as {
    scripts: { build: string };
  };
  const build = () =>
    spawnSync('/bin/sh', ['-c', scripts.build], {
      cwd: copy,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}${nodePath.delimiter}${process.env.PATH ?? ''}` },
    });
  const template = nodePath.join(copy, 'templates/skills/figure-it-out/SKILL.md');
  const current = readFileSync(template, 'utf8');

  writeFileSync(template, 'edited by hand');
  const stale = build();
  expect(stale.status).not.toBe(0);
  expect(stale.stderr).toContain('is stale');
  expect(existsSync(nodePath.join(copy, 'bundled'))).toBe(false);

  writeFileSync(template, current);
  expect(build().status).toBe(0);
  expect(existsSync(nodePath.join(copy, 'bundled'))).toBe(true);
});

it('fails the Dogfood parity CI job on a stale template', () => {
  const { copy } = isolatedInputs();
  expect(runGenerator(copy).status).toBe(0);
  const workflow = parse(
    readFileSync(nodePath.resolve(cli, '../../.github/workflows/ci.yml'), 'utf8'),
  ) as { jobs: Record<string, { name?: string; steps: { run?: string }[] }> };
  const job = Object.values(workflow.jobs).find(({ name }) => name === 'Dogfood parity');
  const command = job?.steps.find(({ run }) => run?.includes('generate-reasoning.ts'))?.run ?? '';
  const check = () =>
    spawnSync('/bin/sh', ['-c', command], {
      cwd: nodePath.resolve(copy, '../..'),
      encoding: 'utf8',
    });
  expect(command).not.toBe('');
  expect(check().status).toBe(0);

  writeFileSync(nodePath.join(copy, 'templates/skills/figure-it-out/SKILL.md'), 'edited by hand');
  const stale = check();
  expect(stale.status).not.toBe(0);
  expect(stale.stderr).toContain('is stale');
});

it('rejects a mistyped flag instead of overwriting templates', () => {
  const { copy } = isolatedInputs();
  expect(runGenerator(copy).status).toBe(0);
  const template = nodePath.join(copy, 'templates/skills/figure-it-out/SKILL.md');
  writeFileSync(template, 'edited by hand');

  const result = runGenerator(copy, '--chekc');
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('Unknown arguments: --chekc');
  expect(readFileSync(template, 'utf8')).toBe('edited by hand');
});

it('puts the connected-account limit before any research step', () => {
  for (const { content } of reasoningTemplates(cli)) {
    const limit = content.indexOf('connected accounts only when the user asks');
    expect(limit).toBeGreaterThan(-1);
    expect(limit).toBeLessThan(content.indexOf('\n# '));
  }
});
