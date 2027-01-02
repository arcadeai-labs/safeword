import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { expect, it } from 'vitest';

import {
  CODEX_SKILL_METADATA_LIMIT,
  codexSkillMetadataCharacters,
  generateCodexPluginAssets,
  generatePluginAssets,
} from '../../src/host-contract/catalogue.js';

const templates = nodePath.resolve(import.meta.dirname, '../../templates');
const skillsRoot = nodePath.join(templates, 'skills');
const referenceModules = [
  'SPEC_DISAMBIGUATION.md',
  'STATE_EXPLORATION.md',
  'CONSTRAINTS_AND_PROOFS.md',
] as const;

function markdownLinkDestination(markdown: string, label: string): string | undefined {
  const marker = `[${label}](`;
  const start = markdown.indexOf(marker);
  if (start === -1) return undefined;
  const destinationStart = start + marker.length;
  const destinationEnd = markdown.indexOf(')', destinationStart);
  if (destinationEnd === -1) return undefined;
  return markdown.slice(destinationStart, destinationEnd);
}

function assertPlaybookReferences(
  assets: readonly { readonly relativePath: string; readonly content: string }[],
  folder: string,
): void {
  const skill = assets.find(asset => asset.relativePath === nodePath.join(folder, 'SKILL.md'));
  if (!skill) throw new Error(`Missing SKILL.md under ${folder}`);

  for (const filename of referenceModules) {
    const link = markdownLinkDestination(skill.content, filename);
    expect(link, `Link for ${filename} in ${folder}`).toBe(`references/${filename}`);
    const target = assets.find(asset => asset.relativePath === nodePath.join(folder, link ?? ''));
    if (!target) throw new Error(`Missing generated asset for ${filename} under ${folder}`);
    if (filename !== 'STATE_EXPLORATION.md') {
      expect(markdownLinkDestination(target.content, 'STATE_EXPLORATION.md')).toBe(
        'STATE_EXPLORATION.md',
      );
    }
  }
}

function runExample(filename: string) {
  const markdown = readFileSync(nodePath.join(skillsRoot, 'formal-methods', filename), 'utf8');
  const program = markdown.split('```js\n', 2)[1]?.split('\n```', 1)[0];
  if (!program) throw new Error(`Missing executable example in ${filename}`);
  const output = execFileSync(process.execPath, ['--input-type=module'], {
    input: program,
    encoding: 'utf8',
    timeout: 5000,
  });
  return JSON.parse(output);
}

it('finds both faults with snapshots and with only the public worker interface', () => {
  const { product, opaque } = runExample('STATE_EXPLORATION.md');
  for (const { clean, dupFault, abaFault } of [product, opaque]) {
    expect(clean.ok).toBe(true);
    expect(dupFault.ok).toBe(false);
    expect(dupFault.witness.actions).toEqual([
      { type: 'start' },
      { type: 'cancel', token: 1 },
      { type: 'finish', token: 1 },
      { type: 'finish', token: 1 },
    ]);
    expect(dupFault.witness.expected.status).toBe('canceled');
    expect(dupFault.witness.actual.status).toBe('complete');
    expect(abaFault.ok).toBe(false);
    expect(abaFault.witness.actions).toHaveLength(5);
    expect(abaFault.witness.actions.at(-1)).toEqual({ type: 'finish', token: 1 });
    expect(abaFault.witness.expected).toEqual({ status: 'pending', activeId: 2 });
    expect(abaFault.witness.actual).toEqual({ status: 'complete', activeId: 2 });
  }
  // All nonempty prefixes through depth five, including repeated no-ops.
  expect(opaque.clean.exploredTraces).toBe(462);
  expect(product.clean.exploredTraces).toBeLessThan(opaque.clean.exploredTraces);
});

it('shows why a passing four-step check cannot rule out a stale completion', () => {
  const { shallow, opaque } = runExample('STATE_EXPLORATION.md');
  expect(shallow.ok).toBe(true);
  expect(shallow.staleDeliveries).toBe(0);
  expect(opaque.clean.staleDeliveries).toBeGreaterThan(0);
  expect(opaque.abaFault.staleDeliveries).toBeGreaterThan(0);
  expect(opaque.abaFault.witness.actions).toHaveLength(5);
});

it('distinguishes a passing boundary sample from exhaustive refactor comparison', () => {
  const { sample, exhaustive } = runExample('CONSTRAINTS_AND_PROOFS.md');
  expect(sample).toEqual({ checked: 7, differences: [] });
  expect(exhaustive).toEqual({ checked: 9, differences: [2, 3] });
});

it('delivers all three bug-shape playbooks across portable and Codex hosts within metadata limits', () => {
  for (const filename of referenceModules) {
    const canonical = readFileSync(nodePath.join(skillsRoot, 'formal-methods', filename), 'utf8');
    expect(canonical).not.toContain('](SKILL.md)');
  }

  const portableAssets = generatePluginAssets(skillsRoot, '3.0.4');
  assertPlaybookReferences(portableAssets, nodePath.join('skills', 'formal-methods'));

  const codexAssets = generateCodexPluginAssets(skillsRoot, '3.0.4');
  expect(codexSkillMetadataCharacters(codexAssets)).toBeLessThanOrEqual(CODEX_SKILL_METADATA_LIMIT);
  assertPlaybookReferences(codexAssets, nodePath.join('skills', 'formal-methods'));
});
