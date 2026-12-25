import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  extractScenarioReviewRubric,
  SCENARIO_RUBRIC_END,
  SCENARIO_RUBRIC_START,
} from '../../scripts/lib/scenario-rubric.js';
import { reviewerPromptInstructions } from '../../src/review/review-rubric.js';
import { SCENARIO_REVIEW_RUBRIC } from '../../src/review/scenario-rubric.generated.js';

const packageRoot = nodePath.resolve(import.meta.dirname, '../..');
const canonicalSkill = readFileSync(
  nodePath.join(packageRoot, 'templates/skills/review-spec/REVIEW.md'),
  'utf8',
);

describe('scenario rubric generation', () => {
  // #9806 measured the complete prompt on both agents, including the rubric separator.
  it.each([
    ['codex', 'b4f366ff7f3ccc936b76e881b80354ea9a78b7ab04e328888cc02de72c0e0692'],
    ['claude', '2bde1ea09528ae06433211cde50c1c9a27ce09aa5cb7ecb593e043586006323a'],
  ])('preserves the evaluated %s specialist instructions', (agent, digest) => {
    expect(
      createHash('sha256').update(reviewerPromptInstructions('scenario-gate', agent)).digest('hex'),
    ).toBe(digest);
  });

  it('keeps the generated reviewer instructions byte-equal to the independent review guide', () => {
    expect(SCENARIO_REVIEW_RUBRIC).toBe(extractScenarioReviewRubric(canonicalSkill));
  });

  it('checks the real action and all binding evidence within the accepted scope', () => {
    expect(SCENARIO_REVIEW_RUBRIC).toContain('Assess the entire current revision afresh');
    expect(SCENARIO_REVIEW_RUBRIC).toContain('A preloaded state alone cannot exercise the action');
    expect(SCENARIO_REVIEW_RUBRIC).toContain(
      'A concrete named test in the ledger or dimensions runs in addition',
    );
    expect(SCENARIO_REVIEW_RUBRIC).toContain(
      'Check each obligation even if another one already blocks',
    );
    expect(SCENARIO_REVIEW_RUBRIC).toContain('Do not invent later actions without a promise');
  });

  it.each([
    ['missing markers', 'rubric'],
    [
      'duplicate start',
      `${SCENARIO_RUBRIC_START} a ${SCENARIO_RUBRIC_START} b ${SCENARIO_RUBRIC_END}`,
    ],
    ['empty block', `${SCENARIO_RUBRIC_START} \n ${SCENARIO_RUBRIC_END}`],
    ['reversed markers', `${SCENARIO_RUBRIC_END} rubric ${SCENARIO_RUBRIC_START}`],
  ])('rejects %s', (_label, skill) => {
    expect(() => extractScenarioReviewRubric(skill)).toThrow();
  });

  it.each(['run-review.ts', '/finish-review', 'Authoring mode', 'Review mode'])(
    'rejects host-only instruction %s inside the independent block',
    instruction => {
      const skill = `${SCENARIO_RUBRIC_START}\n${instruction}\n${SCENARIO_RUBRIC_END}`;
      expect(() => extractScenarioReviewRubric(skill)).toThrow('host-only instruction');
    },
  );
});
