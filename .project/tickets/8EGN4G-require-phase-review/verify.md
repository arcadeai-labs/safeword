# Required review verification

## Verify Checklist

**Test Suite** — The initial fix passed 399 tests across 16 files. The first run reproduced eight failures.
A later regression test reproduced a missing recovery instruction before that was fixed.

**Whole-phase skips** — A disposable project reproduced an unreviewed jump to planning
with only scenario review enabled. The installed hook now stops Write, Edit and MultiEdit
at scenario review. Converting a task into a feature can restart at intake. The new
feature must then pass its intake review. All ten new cases passed in a standalone
harness while the local Vitest runner was busy. A separate check confirmed that
the command explains how to proceed when review is disabled. All 34 phase-provenance scenarios
passed with review disabled.
See the PR for the current Vitest and independent review results.

**Build** — The test wrapper rebuilt the CLI. All five generated surfaces passed.
The lifecycle manifest changed only in the template digest.

**Scenarios** — A rejected skip writes no approval. Historical lines still parse but
cannot substitute for a required review, including after reopening. A later skip cannot
replace separate scenario acceptance. The real hook accepted the normal sequence of
review and acceptance. Four concurrent requests with a review ID left the log unchanged.
The design and per-asset controls and the project opt-out retained their behavior.

**PR Scope:** ✅ PR #124 covers required phase reviews, recovery instructions,
installed copies, tests and generated data. No piggybacked changes.

**Limits** — The current adapters supply no independent proof of a human waiver.
This change never grants one. Changing project policy, introducing a trusted approval
channel and changing fallback reviewer eligibility are out of scope. The CLI tests use
disposable projects and simulated host events. Live host parity remains unverified.

**Review** — Claude approved the review changes and the revised scenario recovery
instructions in separate coordinator reviews before the whole-phase fix.
