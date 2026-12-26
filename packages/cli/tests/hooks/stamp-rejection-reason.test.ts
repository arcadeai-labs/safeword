/** A refused phase exit reports the newest recorded review, not an older one (#8). */

import { tmpdir } from 'node:os';

import { describe, expect, it } from 'vitest';

import { reviewScope, type ReviewStamp } from '../../templates/hooks/lib/review-ledger.js';
import { checkStamps } from '../../templates/hooks/lib/verify-stamp-claims.js';

const SCOPE = reviewScope('T1-slug', 'phase', 'verify');
const stamp = (reviewId: string): ReviewStamp => ({
  scope: SCOPE,
  independence: 'cross-agent',
  reviewId,
});

describe('newest stamp rejection', () => {
  it('gives the newest rejected review its own reason', () => {
    const result = checkStamps([stamp('older'), stamp('newer')], tmpdir(), SCOPE, id => ({
      reviewId: id,
      status: id === 'newer' ? 'stale' : 'changes_requested',
    }));

    expect(result.verified).toEqual([]);
    expect(result.newestRejection).toContain('review newer is stale');
  });

  it('says a review could not be read, not that its id is missing', () => {
    const { newestRejection, rejectionNamesNextStep } = checkStamps(
      [stamp('lost')],
      tmpdir(),
      SCOPE,
      () => undefined, // eslint-disable-line unicorn/no-useless-undefined -- the reader's miss value
    );

    expect(newestRejection).toContain('review lost could not be read');
    expect(newestRejection).not.toContain('--review-id');
    expect(rejectionNamesNextStep).toBe(true);
  });

  it.each([
    ['superseded', true],
    ['stale', false],
    ['changes_requested', false],
  ])('knows whether a %s reason already says what to do', (status, namesNextStep) => {
    const result = checkStamps([stamp('r1')], tmpdir(), SCOPE, id => ({ reviewId: id, status }));

    expect(result.rejectionNamesNextStep).toBe(namesNextStep);
  });
});
