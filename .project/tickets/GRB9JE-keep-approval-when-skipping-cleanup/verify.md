# Verify: keep-approval-when-skipping-cleanup (GRB9JE)

Run on 2026-12-25, 04:33 to 04:49 UTC, on this change combined with `rerun-scenario-review-after-fallback` (AGF2NJ), `finish-already-passing-scenarios` (ZT2RJ9) and public `main` at `e78c4b13f`. The latest full run of this pull request, with this fix in it, passed 12,213 unit tests and 551 scenarios later that day; `recover-from-late-scenario-gaps` (AK1FRZ) has the details. The totals are lower than in earlier runs because pull request 50, now in `main`, removed features and their tests.

## Verify Checklist

**Test Suite:** ✓ 12277/12277 tests pass (21 skipped)
**Gherkin:** ✅ Acceptance lane passes (550 of 550 scenarios)
**Build:** ✅ Success
**Lint:** ✅ Clean
**Typecheck:** ✅ Clean
**Scenarios:** ⏭️ Skipped — a task ticket has no scenario checklist
**Refactor:** ✅ Completed — both places that compare a checklist with its reviewed version share `reviewedLedgerCandidates`
**PR Scope:** ✅ Diff matches ticket scope
**Dep Drift:** ✅ Clean (no dependency changed)
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ No new friction. Walked an assistant from ticking `REFACTOR skip: <reason>`, through adding the final cleanup section as the template writes it, to closing the ticket; worst step = none added; new steps vs before = 0, and no repeat review along the way
**Surface Evidence:** ✅ The Codex hook and the review status command are covered by tests. Real builds with all of this ticket's code passed and closed their tickets: Codex on `9da6bcf3a` and `9aba526e5`, and Claude on `1f1cfc275`. All three skipped their cleanup rows, and none reviewed its scenarios or Implementation Plan again after coding began
**Evidence limits:** ⚠️ The dependency audit exits 1 for one moderate notice in a docs-site library this change does not touch. CI blocks only high ones

## Before and after

| Row ticked after approval                                       | Before         | After          |
| --------------------------------------------------------------- | -------------- | -------------- |
| `REFACTOR <commit>`                                             | Stays approved | Stays approved |
| `REFACTOR skip: <reason>`                                       | Reviewed again | Stays approved |
| `cross-scenario`, open, with a commit or with a reason          | Reviewed again | Stays approved |
| The same section with the template's divider and sentence        | Reviewed again | Stays approved |
| Any of these while the ticket is in `verify` or `done`          | Reviewed again | Stays approved |
| `RED skip:`, `GREEN skip:`, empty reason, unknown commit        | Reviewed again | Reviewed again |
| Any other text                                                  | Reviewed again | Reviewed again |

The `verify` and `done` row applies when the scenarios were reviewed again after the user approved them. Before that, the user's saved approval already covers every phase.

Codex reviewed the finished change as a different agent and approved it with no findings, before the merge (review `c0903ab7-ff56-40e9-ad8b-0ddf282996a4`) and after it (review `02a95315-08ba-404e-835b-6aa31278c9d8`).
