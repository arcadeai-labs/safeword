# Verify: recover-from-late-scenario-gaps (AK1FRZ)

Run on 2026-12-25, 15:48 to 16:08 UTC, on this change combined with `rerun-scenario-review-after-fallback` (AGF2NJ), `finish-already-passing-scenarios` (ZT2RJ9), `keep-approval-when-skipping-cleanup` (GRB9JE) and public `main` at `629b4f75a`. After the run, only one sentence in `TDD.md`, one pinned test value, the generated copies and ticket files changed. Every local test that reads that guide passed again. CI passed on `1f1cfc275`.

## Verify Checklist

**Test Suite:** ✓ 12213/12213 tests pass (14 skipped). The host contract tests that arcadeai-labs/safeword#44 added run in CI, split into 18 jobs; the three files that failed there first pass locally now
**Gherkin:** ✅ Acceptance lane passes (551 of 551 scenarios)
**Build:** ✅ Success
**Lint:** ✅ Clean
**Typecheck:** ✅ TypeScript is clean. ⚠️ The local Python check reports 9 missing annotations in three test helpers that arcadeai-labs/safeword#44 added to `main`. This change does not touch them, and CI does not run that check
**Scenarios:** ⏭️ Skipped — a task ticket has no scenario checklist
**Refactor:** ✅ Completed — every fingerprint comparison goes through `matchesReview`, and `reviewHashes` builds both fingerprints
**PR Scope:** ✅ Diff matches ticket scope
**Dep Drift:** ✅ Clean (no dependency changed)
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ No new friction. Walked an assistant from approved scenarios, through writing the feature in a file its reviewers had been given, to finding a missing scenario late and going back for it; worst step = the scenarios and both plans are reviewed again after going back, which is intended; new steps vs before = 0, and one dead end removed
**Surface Evidence:** ⚠️ The Codex hook and the review status command are covered by tests. A real Claude build on `1f1cfc275` finished and closed its ticket, with 15 approved Codex reviews. It never went back a phase or triggered the code-edit check after writing the feature, so the tests are the proof for both fixes. No Codex build has run on this code
**Evidence limits:** ⚠️ The dependency audit exits 1 for three moderate notices in libraries this change does not touch. CI blocks only high ones

## Before and after

| What happens                                                               | Before                  | After                   |
| -------------------------------------------------------------------------- | ----------------------- | ----------------------- |
| Attached code changes once the feature is being built                      | Approval cancelled      | Stays approved          |
| Attached code changes before `implement`                                   | Approval cancelled      | Approval cancelled      |
| Scenarios, spec, plan, checklist or an attached document change            | Approval cancelled      | Approval cancelled      |
| A feature goes back to an earlier phase                                    | Needs a review to leave | No review               |
| A feature moves forward                                                    | Needs a review to leave | Needs a review to leave |
| A task goes back                                                           | Needs a review to leave | Needs a review to leave |

Recorded progress in the checklist still counts as progress, as GRB9JE describes. Reviews saved by earlier versions keep the old rule.

Codex reviewed the change as a different agent and approved it with no findings (review `688cff03-0a14-4682-9a75-8a8a7ea7b90f`). Each of six deliberate breaks of the new code made a test fail.
