import { describe, expect, it } from 'vitest';

import {
  type BddPhase,
  GENERIC_REVIEW_EVIDENCE,
  getDisqualificationMessage,
  getQualityMessage,
  QUALITY_REVIEW_MESSAGE,
} from '../templates/hooks/lib/quality.js';

describe('Phase review evidence', () => {
  describe('Phase selection', () => {
    it('unknown phase uses phase-neutral evidence instead of claiming implementation', () => {
      const message = getQualityMessage('unknown-phase');
      expect(message).toContain(GENERIC_REVIEW_EVIDENCE);
      expect(message).not.toContain('Phase: implement');
      expect(message).not.toBe(QUALITY_REVIEW_MESSAGE);
    });

    it('uses phase-neutral evidence for an inherited phase name', () => {
      const message = getQualityMessage('toString');
      expect(message).toContain(GENERIC_REVIEW_EVIDENCE);
      expect(message).not.toContain('function toString()');
    });

    it('uses implementation evidence for an inherited TDD step name', () => {
      const message = getQualityMessage('implement', 'toString');

      expect(message).toContain('Phase: implement.');
      expect(message).not.toContain('function toString()');
    });
  });

  describe('Review instructions stay independent of reply style', () => {
    const phaseVariants: [BddPhase, string | undefined, string][] = [
      ['intake', undefined, 'failure modes'],
      ['define-behavior', undefined, 'saved scenario count'],
      ['scenario-gate', undefined, 'human acceptance'],
      ['plan-implementation', undefined, 'riskiest assumption'],
      ['plan-execution', undefined, 'reviewed impl-plan.md'],
      ['implement', undefined, 'X/X tests pass'],
      ['implement', 'red', 'failing test'],
      ['implement', 'green', 'X/X tests pass'],
      ['implement', 'refactor', 'no behavior change'],
      ['verify', undefined, 'N/N scenarios complete'],
      ['done', undefined, '/audit'],
    ];

    it.each(phaseVariants)(
      'getQualityMessage(%s, %s) requests evidence without prescribing a verdict',
      (phase, tddStep, evidence) => {
        const message = getQualityMessage(phase, tddStep);
        expect(message).toContain(`Phase: ${phase}`);
        if (tddStep) expect(message).toContain(`TDD: ${tddStep.toUpperCase()}`);
        expect(message).toContain(evidence);
        expect(message).not.toMatch(/CONFIDENT|BLOCKED|Choice:|Recommendation:/);
        // No legacy free-form prompt leaked through
        expect(message).not.toContain('State what remains uncertain');
        // No cut prose
        expect(message.toLowerCase()).not.toContain('research depth');
        expect(message.toLowerCase()).not.toContain('investigate primary sources');
        expect(message.toLowerCase()).not.toContain('not a list');
      },
    );
  });

  describe('Rule: Per-phase criteria fully restored', () => {
    it('intake evidence cites scope/out_of_scope/done_when AND failure modes AND open questions', () => {
      const message = getQualityMessage('intake');
      expect(message).toContain('scope');
      expect(message).toContain('out_of_scope');
      expect(message).toContain('done_when');
      expect(message.toLowerCase()).toContain('failure modes');
      expect(message.toLowerCase()).toContain('open questions');
    });

    it('define-behavior evidence cites saved coverage, an observable outcome per Rule and the inherited scope edge', () => {
      const message = getQualityMessage('define-behavior');
      expect(message).toContain('dimensions, saved scenario count');
      expect(message).toContain('a falsifiable outcome for each Rule');
      expect(message).toContain('out_of_scope');
      expect(message).toContain(
        'project and milestone non-goals, inherited from the parent for a child',
      );
    });

    it('scenario-gate evidence requires a passing independent review-spec result', () => {
      const message = getQualityMessage('scenario-gate');
      expect(message).toContain('passing independent review-spec result');
    });

    it('REFACTOR evidence cites one refactoring (not batched) AND smell-named AND no behavior change AND tests still pass', () => {
      const message = getQualityMessage('implement', 'refactor');
      expect(message.toLowerCase()).toContain('one refactoring');
      expect(message.toLowerCase()).toContain('not batched');
      expect(message.toLowerCase()).toContain('smell');
      expect(message.toLowerCase()).toContain('no behavior change');
      expect(message.toLowerCase()).toMatch(/tests.*pass/);
    });

    it('done evidence cites /audit AND /verify AND verify.md AND PR scope AND scenario coverage AND refactoring', () => {
      const message = getQualityMessage('done');
      expect(message).toContain('/audit');
      expect(message).toContain('/verify');
      expect(message).toContain('verify.md');
      expect(message.toLowerCase()).toContain('pr scope');
      expect(message.toLowerCase()).toContain('no piggybacked work');
      expect(message.toLowerCase()).toContain('scenario coverage');
      expect(message.toLowerCase()).toContain('refactoring');
    });
  });

  describe('Pending review evidence', () => {
    it('surfaces filenames when learnings nudges are pending', () => {
      const result = getDisqualificationMessage({
        pendingLearningsNudges: [
          '.safeword-project/learnings/eslint-disable-fragility.md',
          '.safeword-project/learnings/foo-bar.md',
        ],
      });
      expect(result).toContain('eslint-disable-fragility.md');
      expect(result).toContain('foo-bar.md');
      expect(result).toMatch(/next user prompt/i);
      expect(result).toContain('/quality-review');
      expect(result).not.toContain('requires /quality-review first');
    });

    it('returns explicit message naming the failure pattern when recentRelevantFailure is set', () => {
      const result = getDisqualificationMessage({
        pendingLearningsNudges: [],
        recentRelevantFailure: 'loc-exceeded',
      });
      expect(result).toContain('loc-exceeded');
      expect(result).toContain('report the evidence');
    });

    it('returns undefined when nudges are empty and no failure pattern is set', () => {
      const result = getDisqualificationMessage({
        pendingLearningsNudges: [],
      });
      expect(result).toBeUndefined();
    });

    it('returns undefined when the pendingLearningsNudges field is omitted entirely', () => {
      const result = getDisqualificationMessage({});
      expect(result).toBeUndefined();
    });
  });
});
