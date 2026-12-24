# Verify: keep-approval-when-skipping-cleanup (GRB9JE)

Run on 2026-12-24, 22:14 to 22:31 UTC, on this change combined with `rerun-scenario-review-after-fallback` (AGF2NJ) and `finish-already-passing-scenarios` (ZT2RJ9). Only this ticket's own files changed afterwards.

## Verify Checklist

**Test Suite:** ✓ 12485/12485 tests pass (21 skipped)
**Gherkin:** ✅ Acceptance lane passes (601 of 601 scenarios)
**Build:** ✅ Success
**Lint:** ✅ Clean
**Typecheck:** ✅ Clean
**Scenarios:** ⏭️ Skipped — a task ticket has no scenario checklist
**Refactor:** ✅ Completed — both places that compare a checklist with its reviewed version now share `reviewedLedgerCandidates`
**PR Scope:** ✅ Diff matches ticket scope
**Dep Drift:** ✅ Clean (no dependency changed)
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ⚠️ The final cleanup section can still trigger repeat reviews. Walked an assistant through ticking `REFACTOR skip: <reason>` and then editing code; worst step = none added; new steps vs before = 0, and three repeat reviews fewer
**Surface Evidence:** ❌ The Codex hook and the review status command are covered by tests, and the real Codex build passed. The real Claude build still lost its approval to the final cleanup section, so the fix is incomplete
**Evidence limits:** ⚠️ The dependency audit exits 1 for one moderate notice in a docs-site library this change does not touch. CI blocks only high ones

## Before and after

| Row ticked after approval                               | Before          | After           |
| ------------------------------------------------------- | --------------- | --------------- |
| `REFACTOR <commit>`                                     | Stays approved  | Stays approved  |
| `REFACTOR skip: <reason>`                               | Reviewed again  | Stays approved  |
| `cross-scenario`, open, with a commit or with a reason  | Reviewed again  | Stays approved  |
| The same section with the template's guidance sentence   | Reviewed again  | Reviewed again  |
| Any new row or section once the ticket is in `verify`   | Reviewed again  | Reviewed again  |
| `RED skip:`, `GREEN skip:`, empty reason, unknown commit | Reviewed again  | Reviewed again  |
| Any other text                                          | Reviewed again  | Reviewed again  |

The two rows about the template's sentence and `verify` still need fixing. They were found by the real Claude build and reproduced in a temporary test. The `verify` row applies when the scenarios were reviewed again after the user approved them.

Codex reviewed the change as a different agent and approved it with no errors (review `cdff44ed-35aa-4b2b-8c83-e05139cf82e4`).
