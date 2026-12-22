import { readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { describe, expect, it } from 'vitest';

import { codexAsset } from './helpers/codex-candidate.js';

const repoRoot = nodePath.resolve(import.meta.dirname, '../../..');
const templatesDirectory = nodePath.join(repoRoot, 'packages/cli/templates');

const skillContent = readFileSync(
  nodePath.join(templatesDirectory, 'skills/verify/SKILL.md'),
  'utf8',
);
const commandContent = readFileSync(
  nodePath.join(templatesDirectory, 'commands/verify.md'),
  'utf8',
);
const dogfoodClaudeSkillContent = readFileSync(
  nodePath.join(repoRoot, '.claude/skills/verify/SKILL.md'),
  'utf8',
);
const codexPluginSkillContent = readFileSync(codexAsset('skills/verify/SKILL.md'), 'utf8');
const dogfoodCursorCommandContent = readFileSync(
  nodePath.join(repoRoot, '.cursor/commands/verify.md'),
  'utf8',
);

// These template surfaces are the source files shipped to installed projects.
// The command template is a thin pointer to the canonical skill (like audit's,
// ticket C7PXFR) — it carries no verify content of its own, so the content
// contracts below apply to the skill copies only.
const templateFiles: [string, string][] = [['skill', skillContent]];

const allVerifySurfaces: [string, string][] = [
  ['template skill', skillContent],
  ['dogfood claude skill', dogfoodClaudeSkillContent],
  ['Codex plugin skill', codexPluginSkillContent],
];

describe('verify command pointer (7PG694)', () => {
  it.each([
    ['template command', commandContent],
    ['dogfood cursor command', dogfoodCursorCommandContent],
  ])('%s is a thin pointer to the canonical skill', (_name, content) => {
    expect(content).toContain('Read and follow the instructions in');
    expect(content).toContain('.safeword/skills/verify/SKILL.md');
    expect(content.split('\n').length).toBeLessThan(10);
  });
});

describe('verify.md artifact step (7PG694)', () => {
  // The done gate blocks on the verify.md artifact; the skill must keep
  // instructing agents to write it (the missing step was this refactor's
  // top critical — pin it so a future cut can't silently regress).
  it.each(allVerifySurfaces)('%s instructs writing the verify.md artifact', (_name, content) => {
    expect(content).toContain('### 7. Write verify.md');
    expect(content).toContain(
      'The all-green collapse in step 8 applies to the **chat report only**',
    );
  });
});

describe('feature Delivery Checklist at verification', () => {
  it.each(allVerifySurfaces)('%s requires current contributor readiness', (_name, content) => {
    expect(content).toContain('safeword ticket delivery-checklist <ticket-id> --json');
    expect(content).toContain(
      'safeword ticket record-delivery-proof <ticket-id> <item-id> <proof-id>',
    );
    expect(content).toContain('`contributor_work_incomplete` blocks the ready verdict');
    expect(content).toContain('Contributor readiness leaves merge authorization pending.');
  });
});

describe('verify current-ticket resolution (#2083)', () => {
  it.each(allVerifySurfaces)(
    '%s runs the installed current-work resolver with the project root',
    (name, content) => {
      if (name === 'Codex plugin skill') {
        expect(content).toContain('project runtime resolve-verify-ticket --cwd "$PROJECT_DIR" --');
      } else {
        expect(content).toMatch(
          /bun "\$PROJECT_DIR\/\.safeword\/hooks\/resolve-verify-ticket\.ts" "\$PROJECT_DIR"/,
        );
      }
    },
  );
});

describe('verify report structure (146)', () => {
  describe('Rule: Status section preserves existing checklist + done-gate evidence patterns', () => {
    it.each(templateFiles)(
      '%s specifies Status section uses existing Verify Checklist',
      (_name, content) => {
        expect(content).toMatch(
          /Status section.*Verify Checklist|Verify Checklist.*Status section/s,
        );
      },
    );

    it.each(templateFiles)('%s lists the required evidence patterns', (_name, content) => {
      expect(content).toContain('✓ X/X tests pass');
      expect(content).toContain('**Gherkin:**');
      expect(content).toContain('All N scenarios marked complete');
      expect(content).toContain('**PR Scope:**');
      expect(content).toContain('**Refactor:**');
      expect(content).toContain('Audit passed');
      expect(content).not.toContain('Without all three patterns');
    });

    it.each(allVerifySurfaces)(
      '%s reports refactor disposition without requiring formal skill invocation',
      (_name, content) => {
        expect(content).toContain('**Refactor:**');
        expect(content).toContain('Completed — <sha/summary>');
        expect(content).toContain('No change warranted — <reason>');
        expect(content).toContain('Skipped — <reason>');
        expect(content).toContain('does not require a formal `$refactor` skill invocation');
      },
    );
  });

  describe('Rule: Decisions section contains only spec/scope/value questions', () => {
    it.each(templateFiles)(
      '%s names Decisions section "Decisions needed (spec / scope / value)"',
      (_name, content) => {
        expect(content).toMatch(/Decisions needed \(spec \/ scope \/ value\)/);
      },
    );

    it.each(templateFiles)(
      '%s explicitly states implementation-path questions go in Actions, not Decisions',
      (_name, content) => {
        expect(content.toLowerCase()).toMatch(/implementation.*(go|belong).*actions/);
      },
    );

    it.each(templateFiles)(
      '%s specifies Decisions section is hidden when empty (no None placeholder)',
      (_name, content) => {
        expect(content.toLowerCase()).toMatch(/decisions section is hidden when empty/);
      },
    );

    it.each(templateFiles)(
      '%s includes at least one concrete spec-vs-impl borderline example',
      (_name, content) => {
        expect(content.toLowerCase()).toContain('borderline classification example');
        // At least one example must mention "implementation-path"
        expect(content.toLowerCase()).toContain('implementation-path');
      },
    );
  });

  describe('Rule: Actions section commits to concrete forward motion', () => {
    it.each(templateFiles)('%s names Actions section "Agent\'s next actions"', (_name, content) => {
      expect(content).toMatch(/Agent's next actions/);
    });

    it.each(templateFiles)(
      '%s specifies each action must be concrete and falsifiable',
      (_name, content) => {
        expect(content.toLowerCase()).toMatch(/concrete.*falsifiable|falsifiable.*concrete/);
      },
    );

    it.each(templateFiles)(
      '%s specifies Actions section is hidden when empty',
      (_name, content) => {
        expect(content.toLowerCase()).toMatch(/actions.*hidden when empty|hidden.*actions.*empty/);
      },
    );
  });

  describe('Rule: Hard cap N=5 per section; aggregate rest', () => {
    it.each(templateFiles)('%s specifies a hard cap of N=5 items per section', (_name, content) => {
      expect(content).toMatch(/cap of \d+|N=5|max(?:imum)? of 5|hard cap.*5/i);
    });

    it.each(templateFiles)(
      '%s specifies the aggregation format when items exceed cap',
      (_name, content) => {
        expect(content).toMatch(/N others, see test-definitions\.md/);
      },
    );
  });

  describe('Rule: All-green collapse to single-line verdict', () => {
    it.each(templateFiles)(
      '%s specifies single-line "Ready to mark done" when all green and no decisions/actions',
      (_name, content) => {
        // The skill must specify that under all-pass + zero-items, the report
        // collapses to a single-line verdict.
        expect(content.toLowerCase()).toContain('single-line verdict');
        expect(content).toContain('Ready to mark done.');
      },
    );

    it.each(templateFiles)('%s explicitly states empty sections are hidden', (_name, content) => {
      expect(content.toLowerCase()).toContain('empty sections are hidden');
    });
  });

  describe('Rule: PR scope prevents piggybacked changes', () => {
    it.each(templateFiles)('%s includes PR Scope in the Verify Checklist', (_name, content) => {
      expect(content).toContain('**PR Scope:**');
      expect(content).toContain('Diff matches ticket scope');
      expect(content).toContain('Piggybacked changes');
    });

    it.each(templateFiles)('%s blocks all-green collapse when PR scope fails', (_name, content) => {
      expect(content).toMatch(/PR Scope[\s\S]*one purpose/);
      expect(content).toMatch(/PR scope fails[\s\S]*do not collapse/);
      expect(content).toContain('Ready to mark done');
    });

    it.each(templateFiles)(
      '%s routes unrelated work to split, revert, or scope decision',
      (_name, content) => {
        expect(content).toContain('Nice-to-have refactors');
        expect(content).toContain('opportunistic fixes');
        expect(content).toContain('separate tickets/PRs');
        expect(content).toContain('split/revert/follow-up action');
      },
    );
  });

  describe('Rule: section 2 consumes safeword test-plan (5FF0ZD)', () => {
    it.each(allVerifySurfaces)(
      '%s invokes the single shared verification command',
      (_name, content) => {
        expect(content).toContain('project verify --json');
        expect(content).not.toContain('bash -c');
        expect(content).not.toContain('node_modules/.bin/safeword');
      },
    );

    it.each(templateFiles)(
      '%s carries no inline per-language test/build branch',
      (_name, content) => {
        expect(content).not.toMatch(/uv run pytest|go test|cargo test|go build|cargo build/);
      },
    );
  });

  describe('Rule: local verify classifies environment limits (469)', () => {
    it.each(allVerifySurfaces)('%s preflights temporary git repo creation', (_name, content) => {
      expect(content).toContain('LOCAL_EVIDENCE_LIMITS');
      expect(content).toContain('.git/hooks/: Operation not permitted');
    });

    it.each(allVerifySurfaces)(
      '%s reports environment limits separately from product failures',
      (_name, content) => {
        expect(content).toContain('Local environment limitation');
        expect(content).toContain('Evidence limits');
        expect(content).toContain('not proof of product failure');
        expect(content).toContain('affected failures are not product evidence');
      },
    );

    it.each(allVerifySurfaces)(
      '%s routes local Cucumber wrapper timeouts to isolated evidence',
      (_name, content) => {
        expect(content).toContain('packages/cli/tests/integration/cucumber-bdd.test.ts');
        expect(content).toContain('bun run --cwd packages/cli test:bdd');
        expect(content).toContain('Cucumber wrapper timed out under full-suite load');
        expect(content).toContain('CI reproduces it');
      },
    );
  });

  // Generator failure, skipped lanes and exit propagation run in commands/project-checks.test.ts.
});
