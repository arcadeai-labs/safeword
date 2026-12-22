import {
  checkHistoryAgainstTrustedCutoff,
  type RetrospectiveHistoryRequest,
  type RetrospectiveHistoryResult,
} from './retrospective-history-core.js';
import { RETROSPECTIVE_POLICY as policy } from './retrospective-policy.js';

export type {
  RetrospectiveHistoryRequest,
  RetrospectiveHistoryResult,
} from './retrospective-history-core.js';
export { RETROSPECTIVE_TICKET } from './retrospective-history-core.js';

export const RETROSPECTIVE_CUTOFF = policy.cutoff;
export const RETROSPECTIVE_LEDGER = policy.ledger;
export const RETROSPECTIVE_FEATURE = policy.feature;

/** Historical eligibility is only a prerequisite; it never authorizes VERIFIED. */
export function checkRetrospectiveHistory(
  projectRoot: string,
  request: RetrospectiveHistoryRequest,
): RetrospectiveHistoryResult {
  return checkHistoryAgainstTrustedCutoff(projectRoot, request, RETROSPECTIVE_CUTOFF);
}
