import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { testAsset } from '../helpers/claude-candidate.js';

const readRepoFile = (relativePath: string): string =>
  readFileSync(testAsset(relativePath), 'utf8');

const scenarioGuides = [
  'packages/cli/templates/skills/bdd/SCENARIO_GATE.md',
  '.safeword/skills/bdd/SCENARIO_GATE.md',
  '.claude/skills/bdd/SCENARIO_GATE.md',
  'packages/cli/codex-plugin/skills/bdd/references/SCENARIO_GATE.md',
  'plugin/skills/bdd/SCENARIO_GATE.md',
];

describe('scenario gate decision language', () => {
  it.each(scenarioGuides)('%s separates review context from native signoff', path => {
    const native = readRepoFile(path)
      .split('On Claude and Codex with native hooks', 2)[1]
      ?.split('On other hosts', 1)[0];
    expect(native).toMatch(
      /examples, boundaries and reviewer notes in a separate progress update/iu,
    );
    expect(native).toMatch(/only the exact hook-supplied brief as your entire final reply/iu);
  });

  it.each(scenarioGuides)('%s asks users about completeness in plain language', path => {
    const content = readRepoFile(path);

    expect(content).toContain(
      'Do these scenarios fully describe the intended behavior and important boundaries, or is anything missing?',
    );
    const ask = content.indexOf('Get human approval of the reviewed set');
    const specialist = content.indexOf('recorded in the `scenario-gate` review stamp');
    expect(content).not.toContain('Run the general review second');
    expect(specialist).toBeGreaterThan(0);
    expect(ask).toBeGreaterThan(specialist);
    expect(content.slice(0, ask)).not.toContain('Do these scenarios fully describe');
    expect(content).not.toContain('### Scenario saturation');
    expect(content).not.toContain('### Coverage saturation');
    expect(content).not.toMatch(/saturated at/iu);
  });
});
