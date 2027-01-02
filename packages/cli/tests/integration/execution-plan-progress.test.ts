import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { expect, it } from 'vitest';

import { admitThroughInstalledCli, featureFixture } from '../fixtures/delivery-cli.js';
import { initGitRepo, runCli } from '../helpers.js';
import { writePlanningInventories } from '../planning-fixtures.js';
import { cleanupTrustedReviewerDirectories } from '../review-fixtures.js';

it('keeps execution approval for committed progress but rejects a changed scenario', async () => {
  const cwd = featureFixture(false, 'implement');
  try {
    initGitRepo(cwd);
    writePlanningInventories(cwd);
    const folder = path.join(cwd, '.project/tickets/ABC123-feature');
    writeFileSync(
      path.join(folder, 'ticket.md'),
      '---\nid: ABC123\ntype: feature\nphase: implement\nproduct_plan_contract: v1\n---\n',
    );
    writeFileSync(
      path.join(folder, 'spec.md'),
      `## Product Bet

- Expected outcome: Show the answer.
- Persona outcome inventory: Builder sees the answer.
- Known facts: The answer is 42.
- Assumptions: Local caller.
- Unresolved product decisions: none
- Success threshold: One correct display.
- Project non-goals: Publishing.

## Jobs To Be Done

### display.BU1 — Display the answer

#### display.BU1.R1 — Show a number

## Surfaces

Affected:
- Safeword CLI
`,
    );
    writeFileSync(
      path.join(cwd, 'features/feature.feature'),
      '@display.BU1.R1 @surface.safeword-cli\nFeature: Answer\n  Scenario: Display the answer\n    When I request the answer\n    Then I see 42\n',
    );
    writeFileSync(
      path.join(folder, 'impl-plan.md'),
      `# Implementation Plan

**Status:** planned

## Approach

Return the local answer.

## Architecture applicability

skip: The project has one local function.

## Data applicability

skip: The function stores nothing.

## Implementation Inspiration

skip: No external sources.
`,
    );
    const ledger = path.join(folder, 'test-definitions.md');
    const scenario = '### Scenario: Display the answer\n\n- [ ] RED\n- [ ] GREEN\n- [ ] REFACTOR\n';
    writeFileSync(ledger, scenario);
    await admitThroughInstalledCli(cwd);
    const authorization = async () => {
      const result = await runCli(['ticket', 'coding-authorization', 'ABC123', '--json'], {
        cwd,
        env: { NODE_ENV: 'test', SAFEWORD_REVIEW_KEY_ROOT: path.join(cwd, '.review-keys') },
      });
      return JSON.parse(result.stdout).data.coding_authorization;
    };
    expect(await authorization()).toBe('authorized');

    writeFileSync(ledger, scenario.replace('[ ] RED', '[x] RED 0000000'));
    expect(await authorization()).toBe('denied');

    execFileSync('git', ['add', 'features/feature.feature'], { cwd });
    execFileSync('git', ['commit', '-m', 'Display the answer'], { cwd });
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
    const progress = scenario.replace('[ ] RED', () => `[x] RED ${sha}`);
    writeFileSync(ledger, progress);
    expect(await authorization()).toBe('authorized');
    writeFileSync(ledger, progress.replace('Display', 'Publish'));
    expect(await authorization()).toBe('denied');
  } finally {
    cleanupTrustedReviewerDirectories();
    rmSync(cwd, { recursive: true, force: true });
  }
});
