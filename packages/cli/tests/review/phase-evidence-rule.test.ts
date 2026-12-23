/** The ticket's recorded phase bounds what evidence a general review can demand (#10). */

import { describe, expect, it } from 'vitest';

import { reviewerPromptInstructions } from '../../src/review/review-rubric.js';

const PHASE_RULE = 'use it only to decide which evidence is due now';

describe('phase evidence rule', () => {
  it('tells general reviewers what each phase owes without excusing defects', () => {
    const prompt = reviewerPromptInstructions('quality-review', 'codex');

    expect(prompt).toContain(PHASE_RULE);
    expect(prompt).toContain('At implement, judge the change and its tests');
    expect(prompt).toContain('At verify, an unsupported or false claim is an error');
    expect(prompt).toContain('The phase never excuses a defect');
  });

  it.each([
    'scenario-gate',
    'plan-implementation',
    'plan-execution',
    'delivery-compatibility',
    'executable-red',
    'retrospective-eligibility',
    'retrospective-proof',
  ] as const)('leaves the %s specialist prompt alone', kind => {
    expect(reviewerPromptInstructions(kind, 'codex')).not.toContain(PHASE_RULE);
  });

  it('leaves the Product Plan prompt alone', () => {
    expect(reviewerPromptInstructions('quality-review', 'codex', 'product-plan')).not.toContain(
      PHASE_RULE,
    );
  });
});
