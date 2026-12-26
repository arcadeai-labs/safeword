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
    ['codex', 'd2f04340b32d7f287e4d2ab36da3731f032fea2908343b1707072be65ff470e9'],
    ['claude', 'c40d6bafb5e22a908c168939bf07051d609f9cddc471a06e30af15a12e52759b'],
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
    expect(SCENARIO_REVIEW_RUBRIC).toContain('Independent obligation isolation:');
    expect(SCENARIO_REVIEW_RUBRIC).toContain('Boundary and removed-limit discrimination:');
    expect(SCENARIO_REVIEW_RUBRIC).toContain('Real action and persisted state:');
    expect(SCENARIO_REVIEW_RUBRIC).toContain('Inspect all Rules even if you find one gap early');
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
