// Evidence reminders for phase reviews. The handbook owns communication guidance.
import type { CANONICAL_PHASES } from './phase-provenance.js';

/** Derived from CANONICAL_PHASES so a new phase is a compile error here, not drift. */
export type BddPhase = (typeof CANONICAL_PHASES)[number];

export const GENERIC_REVIEW_EVIDENCE =
  'Work update: check what changed, what was verified and what remains unresolved.';

const PHASE_EVIDENCE: Record<BddPhase, string> = {
  intake:
    'Phase: intake. Check that scope/out_of_scope/done_when are bounded, failure modes were surfaced, and open questions are resolved (or explicitly deferred).',
  'define-behavior':
    'Phase: define-behavior. Check the dimensions, saved scenario count, and a falsifiable outcome for each Rule. Check what the scope edge excludes: out_of_scope plus the project and milestone non-goals, inherited from the parent for a child.',
  'scenario-gate':
    'Phase: scenario-gate. Check one passing independent review-spec result on the current scenarios and ledger, N validated scenarios, and human acceptance of the reviewed set before advancing.',
  'plan-implementation':
    'Phase: plan-implementation. Check a parse-valid impl-plan.md (five required sections content-or-skip, plus optional Doc impact, status planned), the riskiest assumption named with its proving scenario, and the independent review passed (or its pending state recorded).',
  'plan-execution':
    'Phase: plan-execution. Check the current reviewed impl-plan.md whose accepted decisions bound the execution work; sibling 7CAMAD supplies the execution-plan.md completion contract.',
  implement: 'Phase: implement. Check the passing artifact (X/X tests pass; scenario checked off).',
  verify:
    'Phase: verify. Check /verify result (X/X tests; N/N scenarios complete) and that no scenarios are stale.',
  done: "Phase: done. Check /audit passed, /verify passed, verify.md present, PR scope checked against the ticket (no piggybacked work), scenario coverage validated (no behaviors emerged that aren't in test-definitions), and any clear-win cross-scenario refactoring done.",
};

/** TDD-step-specific evidence for implement phase (RED/GREEN/REFACTOR). */
const TDD_STEP_EVIDENCE: Record<string, string> = {
  red: 'Phase: implement (TDD: RED). Check the failing test, the missing behavior it names, and that the assertion is independent of the implementation.',
  green:
    'Phase: implement (TDD: GREEN). Check X/X tests pass, that you wrote only what the test requires, and no mocks where real deps would work.',
  refactor:
    'Phase: implement (TDD: REFACTOR). Check one refactoring applied (not batched), the smell it addressed (duplication / long-fn / nesting / magic / dead-code / naming), no behavior change, and X/X tests still pass.',
};

/** Phase-aware evidence without inventing an implementation phase for generic work. */
export function getQualityEvidence(phase?: BddPhase | string, tddStep?: string | null): string {
  if (phase === 'implement' && tddStep && Object.hasOwn(TDD_STEP_EVIDENCE, tddStep)) {
    return TDD_STEP_EVIDENCE[tddStep] ?? GENERIC_REVIEW_EVIDENCE;
  }
  if (phase && Object.hasOwn(PHASE_EVIDENCE, phase)) {
    return PHASE_EVIDENCE[phase as BddPhase];
  }
  return GENERIC_REVIEW_EVIDENCE;
}

/**
 * The default quality review prompt (backwards compatible export).
 * Used when no phase is detected. Cursor's stop hook consumes this directly.
 */
export const QUALITY_REVIEW_MESSAGE = PHASE_EVIDENCE.implement;

/**
 * Get phase-appropriate quality review message.
 * During implement phase, uses TDD-step-specific evidence when tddStep is provided.
 * Falls back to phase-neutral evidence when the phase is unknown.
 */
export function getQualityMessage(phase?: BddPhase | string, tddStep?: string | null): string {
  return getQualityEvidence(phase, tddStep);
}

/** Flag unresolved evidence for the optional phase review. */
export function getDisqualificationMessage(options: {
  pendingLearningsNudges?: string[];
  recentRelevantFailure?: string;
}): string | undefined {
  const messages: string[] = [];
  const pending = options.pendingLearningsNudges ?? [];
  if (pending.length > 0) {
    const files = pending.map(f => f.split('/').pop() ?? f).join(', ');
    messages.push(
      `Novel-claim nudge pending for: ${files}. The next user prompt will clear it automatically. If any claim is load-bearing, run /quality-review now to verify against primary sources before relying on it.`,
    );
  }
  if (options.recentRelevantFailure) {
    messages.push(
      `Check the previously observed failure and report the evidence for ${options.recentRelevantFailure}.`,
    );
  }
  return messages.length > 0 ? messages.join('\n') : undefined;
}
