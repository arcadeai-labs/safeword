# Verify: Reminder at 400 lines, block at 1,200 (B1060J)

Checked on 2026-12-27 at `113ee24926`, which is public `main` at `827be0e122` plus this change.

## Verify Checklist

**Test Suite:** ✓ 11462/11462 tests pass (12 skipped) in CI on Node 24. Node 22 passes too, and so does every host contract group on both
**Gherkin:** ✅ Acceptance lane passes, 540 of 540 scenarios in CI
**Build:** ✅ Success, command line and docs site
**Lint:** ✅ Clean
**Typecheck:** ✅ TypeScript is clean. No Python changed
**Scenarios:** ⏭️ Skipped — task with inline tests
**Refactor:** ✅ No change warranted — the reminder joins the existing line count in the same hook
**PR Scope:** ✅ Diff matches the ticket's scope
**Dep Drift:** ✅ Clean, no dependency changes
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ Less friction. Walked an agent through growing one change from 150 to 1,300 lines; worst step = the block at 1,200, which a commit clears; new steps vs before = 0
**Surface Evidence:** ✅ Real hooks, below
**Evidence limits:** ⚠️ Not tried in a live Claude, Codex or Cursor session, or on Windows. The dependency check reports three moderate notices already on `main`.

## Walk through the real hooks

One session in a throwaway repository, running the pre-edit and post-edit hooks for each step.

| Uncommitted lines | Edit    | Reminder |
| ----------------- | ------- | -------- |
| 150, 390          | Allowed | None     |
| 450               | Allowed | Yes      |
| 560               | Allowed | None     |
| 700, 1,000        | Allowed | Yes      |
| 1,190             | Allowed | None     |
| 1,230             | Allowed | Yes      |
| Next edit         | Blocked |          |
| After a commit    | Allowed | None     |

The edit that reached 1,230 lines was allowed because the hook reads the count from before the edit.

## Tests on a Mac

2,283 of the 2,286 related tests passed. Three timed out while other sessions were using the machine: two in `propagation-cursor-cli-policy.test.ts` and one in `codex-context-runtime.test.ts`. Both files pass alone.
