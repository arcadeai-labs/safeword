import { readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { describe, expect, it } from 'vitest';

const repoRoot = nodePath.resolve(import.meta.dirname, '../../../..');

// commands/verify.md is a thin pointer at the skill since 7PG694 — it carries
// no Gherkin guidance of its own.
const verifyGuidanceFiles = [
  nodePath.join(repoRoot, 'packages/cli/templates/skills/verify/SKILL.md'),
  nodePath.join(repoRoot, '.claude/skills/verify/SKILL.md'),
];

const doneGateGuidanceFiles = [
  nodePath.join(repoRoot, 'packages/cli/templates/hooks/stop-quality.ts'),
  nodePath.join(repoRoot, '.safeword/hooks/stop-quality.ts'),
];

describe('Gherkin verify evidence documentation (BFCWDB)', () => {
  it.each(verifyGuidanceFiles)('%s reports the Gherkin acceptance lane', file => {
    const content = readFileSync(file, 'utf8');

    // The lane is resolved by test-plan (--kind bdd), not a hardcoded test:bdd probe.
    expect(content).toContain('test-plan --kind bdd');
    expect(content).toContain('**Gherkin:**');
    expect(content).toContain('Skipped — no acceptance lane detected');
  });

  it.each(doneGateGuidanceFiles)(
    '%s checks Gherkin evidence through the shared done gate',
    async file => {
      const content = readFileSync(file, 'utf8');

      expect(content).toContain('checkProjectVerification(projectDir, verifyContent)');
      const { checkVerifyArtifact } = await import(
        nodePath.join(nodePath.dirname(file), 'lib/done-gate.ts')
      );
      const scope = '**PR Scope:** ✅ Diff matches ticket scope';
      expect(
        checkVerifyArtifact(`${scope}\n**Gherkin:** ⏭️ Skipped — no acceptance lane detected`).ok,
      ).toBe(true);
      expect(checkVerifyArtifact(`${scope}\n**Gherkin:** ❌ Failed`)).toMatchObject({
        ok: false,
        reason: expect.stringContaining('Gherkin failed'),
      });
    },
  );
});
