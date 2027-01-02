import { readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { describe, expect, it } from 'vitest';

const repoRoot = nodePath.resolve(import.meta.dirname, '../../../..');

function readProse(path: string): string {
  return readFileSync(nodePath.join(repoRoot, path), 'utf8').replaceAll(/\s+/gu, ' ');
}

const scenarioCloseRule =
  "run this feature's completed scenarios and the tests for the code you changed. Run the full suite here only if it is fast. Otherwise, it runs once in Verify or CI.";

describe('scenario close test scope (issue #159)', () => {
  it.each([
    'packages/cli/templates/skills/bdd/TDD.md',
    '.safeword/skills/bdd/TDD.md',
    '.claude/skills/bdd/TDD.md',
  ])('%s scopes both scenario-close instructions to related tests', path => {
    const tdd = readProse(path);

    expect(tdd.split(scenarioCloseRule)).toHaveLength(3);
    expect(tdd).not.toMatch(/run the full suite once/iu);
    expect(tdd).not.toContain('implementation tests and `test:bdd` pass');
  });

  it.each(['packages/cli/templates/guides/testing-guide.md', '.safeword/guides/testing-guide.md'])(
    '%s gives the same scenario-close scope',
    path => {
      expect(readProse(path)).toContain(scenarioCloseRule);
    },
  );
});
