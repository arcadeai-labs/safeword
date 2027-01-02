import type { PlanningReviewIdentity } from './planning-role-context.js';
import { RELEASED_INSTRUCTIONS } from './released-instructions.generated.js';

/** The SHA-256 of the instructions each planning reviewer received in one Safeword release. */
export type ReviewInstructions = { readonly version: string } & Readonly<
  Record<PlanningReviewIdentity['review_kind'], string>
>;

/**
 * Releases whose reviewers could have given this approval. Updating Safeword must not cancel
 * approved work, so an approval counts under the instructions that produced it. Only releases
 * qualify: unreleased instructions could come from a checkout the reviewed project can edit.
 * Remove a release here to make everyone review again under newer instructions.
 */
export function releasesThatReviewed(
  identity: PlanningReviewIdentity | undefined,
): readonly ReviewInstructions[] {
  if (identity === undefined) return [];
  return RELEASED_INSTRUCTIONS.filter(
    release => release[identity.review_kind] === identity.canonical_contract_digest,
  );
}

/** Releases up to 3.0.4 did not attach the scenario ledger to an Execution Plan review. */
export function attachesScenarioLedger({ version }: ReviewInstructions): boolean {
  return version !== '3.0.3' && version !== '3.0.4';
}
