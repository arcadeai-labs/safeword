---
id: ERPFTG
slug: reviewed-files-decide-overlap
type: patch
phase: done
status: done
created: 2026-12-22T23:44:30.554Z
last_modified: 2026-12-22T23:44:30.554Z
scope:
  - "Count an overlap between two phase-exit reviews of the same kind only on files both reviews read: each review's targets minus the large generated files it excluded (`excluded_targets`)"
  - "A regression test covering an exclusion on either side of the overlap"
out_of_scope:
  - "Changing which files a review excludes, or how exclusions are reported"
  - "Any other part of the newest-review-decides rule: timing, running reviews, failed or cancelled reviews"
done_when:
  - "The new regression test fails before the change and passes after it"
  - "The review job and scenario sign-off tests, CLI typecheck and lint pass"
---

# Stop generated files a review skipped from cancelling its approval

**Goal:** A newer review cancels an older approval only when both reviews actually read a file they share.

**Why:** Bugbot on arcadeai-labs/safeword#2: review overlap counts every requested target, including large generated files the review excluded, so a newer objection sharing only such a file cancels an unrelated approval and forces an extra review.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-22T23:44:30.554Z Started: Created ticket ERPFTG
- 2026-12-22T23:58:00Z RED at 7234c1371: the new test fails because an objection sharing only `generated.js`, which the approval excluded, cancels the approval. GREEN at 4ac0023ce: `sameWorkReviews` in `packages/cli/src/review/job.ts` compares read targets (`effectiveReviewTargets`, falling back to all targets when a review has no valid exclusion list) on both sides. Review job and scenario sign-off tests 178/178, CLI typecheck and lint clean.
- 2026-12-23T00:08:34.217Z Phase: intake → implement
- 2026-12-23T00:10:10.938Z Phase: implement → verify
- 2026-12-23T00:15:00Z Verified in the public-repo checkout at 4ac0023ce. Codex intake review bcaf1abe approved; implement review 897840e8 approved with no findings (both cross-agent, stamped here). Review job plus scenario sign-off tests 178/178; the new test alone fails against the pre-fix `job.ts` from 7234c1371 (the approval is cancelled); CLI `tsc --noEmit` and eslint on both files exit 0.
- 2026-12-23T00:17:33.689Z Phase: verify → done
