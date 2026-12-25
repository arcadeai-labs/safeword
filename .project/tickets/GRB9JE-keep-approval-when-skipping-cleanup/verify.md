# Verify: keep-approval-when-skipping-cleanup (GRB9JE)

Run on 2026-12-25, 01:23 to 01:39 UTC, on this change combined with `rerun-scenario-review-after-fallback` (AGF2NJ) and `finish-already-passing-scenarios` (ZT2RJ9). Lint then failed on one line of the new test. That line was fixed, and lint, types and its test file passed again at 01:40 UTC. Nothing else changed except this ticket's own files.

## Verify Checklist

**Test Suite:** ✓ 12485/12485 tests pass (21 skipped)
**Gherkin:** ✅ Acceptance lane passes (601 of 601 scenarios)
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
**Surface Evidence:** ⚠️ The Codex hook and the review status command are covered by tests, and a real Codex build passed on the previous version. The real Claude build on this version has not run yet
**Evidence limits:** ⚠️ The dependency audit exits 1 for one moderate notice in a docs-site library this change does not touch. CI blocks only high ones

## Before and after

| Row ticked after approval                                       | Before         | After          |
| --------------------------------------------------------------- | -------------- | -------------- |
| `REFACTOR <commit>`                                             | Stays approved | Stays approved |
| `REFACTOR skip: <reason>`                                       | Reviewed again | Stays approved |
| `cross-scenario`, open, with a commit or with a reason          | Reviewed again | Stays approved |
| The same section with the template's guidance sentence           | Reviewed again | Stays approved |
| Any of these while the ticket is in `verify` or `done`          | Reviewed again | Stays approved |
| `RED skip:`, `GREEN skip:`, empty reason, unknown commit        | Reviewed again | Reviewed again |
| Any other text                                                  | Reviewed again | Reviewed again |

The `verify` and `done` row applies when the scenarios were reviewed again after the user approved them. Before that, the user's saved approval already covers every phase.

Codex reviewed the finished change as a different agent and approved it with no findings (review `9ce538c6-12cb-4be4-9edf-053dc4355bc5`). The one-line lint fix to the test came after that review.
