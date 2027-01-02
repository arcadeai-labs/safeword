# Verified final revision

**Status:** Proposed
**Date:** 2026-12-15
**Ticket:** JD4Q7T
**Supersedes in part:** [Local delivery completion](local-delivery-completion.md) for receipt issuance.

The local closure receipt remains worktree-local and bound to the full commit.
A changed HEAD or a verification report edit cannot establish that checks ran
on the resulting commit. The verifier must observe a passing done check between
matching clean checkout observations before publishing v2. Treat older receipts
as hints requiring verification. Keep status reads free of side effects and
preserve separate human authority over every publication action.

This costs a final check after closure edits. It avoids storing a commit's own
identity inside a tracked report or requiring builders to repair state. A crash
during verification loses temporary credit, never ticket history. A mixed
bundle must be reconciled before relying on this guarantee. Reassess if a
trusted runner can already attest the same complete local boundary.

## Review coverage through closure

These limits extend [review provenance](semantically-projected-planning-review-provenance.md)
without rewriting decisions in the [ledger](digest-bound-planning-decisions-in-the-shared-review-ledger.md).

- Keep recorded planning approvals when the only change removes `@wip`. Match
  the original review against one of the two most recent committed versions of
  the feature. Pending decisions stay pending. Switching to `@live` or changing
  another input still requires fresh review.
- Preserve whole-change approval across forward phase and status updates,
  appended progress, plan reconciliation metadata, checklist results and
  report additions for this ticket. Changes to scope, decisions, required proof
  or the work itself still require review.
- An independent follow-up on the same work can explicitly resolve an earlier
  objection for closure. Generic approval leaves the objection open.

After rollback or with an older reader, refresh any review whose coverage
cannot be established. Verify the closing commit again on a matched bundle.
