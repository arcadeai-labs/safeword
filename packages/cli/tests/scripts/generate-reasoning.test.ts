import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, expect, it } from 'vitest';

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
