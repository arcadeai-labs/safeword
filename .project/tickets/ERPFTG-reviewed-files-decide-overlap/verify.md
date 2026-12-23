# Verify — reviewed-files-decide-overlap (ERPFTG)

Run 2026-12-22 on branch `review-overlap-reviewed-files` (origin: the public repository). The test is commit `7234c1371` and the fix is commit `4ac0023ce`: `sameWorkReviews` in `packages/cli/src/review/job.ts` now counts an overlap only on files both reviews read.

## Verify Checklist

**Test Suite:** ✅ Targeted lane passes locally on `4ac0023ce`: `tests/review/job.test.ts` plus `tests/review/scenario-handoff.test.ts`, 178/178 in one run.
**Gherkin:** ⏭️ N/A — patch ticket, no feature file.
**Build:** ✅ CLI build succeeds locally (the test wrapper rebuilds `dist/` before the run).
**Lint:** ✅ Clean. `eslint` on `packages/cli/src/review/job.ts` and `packages/cli/tests/review/job.test.ts` exits 0.
**Typecheck:** ✅ Clean. `tsc --noEmit` in `packages/cli` exits 0.
**Scenarios:** ⏭️ Skipped (patch ticket, no test-definitions.md). Inline `done_when`: 2/2 met.
**Refactor:** ✅ No change warranted. One small helper (`readTargets`) reuses the existing `effectiveReviewTargets`.
**PR Scope:** ✅ Diff against `main` matches ticket scope: `packages/cli/src/review/job.ts` (+12/−3), `packages/cli/tests/review/job.test.ts` (one test, plus an optional exclusions argument on its existing helper), and this ticket folder. Exclusion selection and reporting are untouched, as are timing, running, failed and cancelled reviews.
**Dep Drift:** ✅ Clean. No dependency changed.
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation. Read targets come from `effectiveReviewTargets`, the same exclusion-aware list the coverage check uses, and fall back to every target when a review has no valid exclusion list.
**Experience:** ⏭️ N/A — not persona-facing.
**Surface Evidence:** ⏭️ N/A — no product surface changes.
**Evidence limits:** ⚠️ The full suite was not run locally; public CI's test jobs on the pull request are the full-suite proof.

## done_when evidence

| Criterion | Evidence | Result |
| --- | --- | --- |
| The new regression test fails before the change and passes after it | With `job.ts` from `7234c1371` (before the fix), "ignores an overlap on a file either review excluded instead of reading" fails: the approval's status no longer matches `approved`. On `4ac0023ce` it passes within the 178/178 run. | pass |
| The review job and scenario sign-off tests, CLI typecheck and lint pass | `job.test.ts` + `scenario-handoff.test.ts` 178/178; `tsc --noEmit` exit 0; `eslint` on both files exit 0 | pass |

**Quality review:** Codex (cross-agent). Intake review bcaf1abe approved the scope. Implement review 897840e8 approved with no findings: overlap now uses the files each review read on both sides, the test covers an exclusion by either review, and the timing and lifecycle rules are unchanged.
