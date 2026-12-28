# Verify: Let Safeword check and repair itself when packages are out of date (TB99CW)

Checked on 2026-12-28 at `890b4f82b0`, which is public `main` at `1d599940ba` plus this change.

## Verify Checklist

**Test Suite:** ✓ 319/319 tests pass across the six files closest to the change. Earlier, 53 related files gave 1,120 passes, 1 skipped and 2 failures; see below. The full suite runs in CI on the pull request
**Gherkin:** ⏭️ Skipped locally — the acceptance lane runs in CI on the pull request
**Build:** ✅ Success, as part of the test run
**Lint:** ✅ Clean
**Typecheck:** ✅ Clean
**Scenarios:** ⏭️ Skipped — task with inline tests
**Refactor:** ✅ No change warranted — two small functions beside the existing recovery check
**PR Scope:** ✅ Diff matches the ticket's scope
**Dep Drift:** ✅ Clean, no dependency changes
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ Less friction. Walked a developer with out-of-date packages through `bunx safeword status`; worst step = an unlisted spelling is still blocked and prints the repair; new steps vs before = 0
**Surface Evidence:** ✅ Real hook, below
**Evidence limits:** ⚠️ Not tried in a live Claude, Codex or Cursor session, or on Windows

Audit passed. No dependency violations, and no document described the old behavior.

## Walk through the real hook

A throwaway project with the published Safeword 3.0.4 installed and its lockfile changed afterwards.

| Command                                  | Before  | After   |
| ---------------------------------------- | ------- | ------- |
| `bunx safeword doctor`                   | Blocked | Allowed |
| `bunx safeword status`                   | Blocked | Allowed |
| `bunx safeword install`                  | Blocked | Allowed |
| `bunx vitest run`                        | Blocked | Blocked |
| `bunx safeword doctor && bun run test`   | Blocked | Blocked |
| `bunx safeword status \| bunx vitest run` | Blocked | Blocked |

`bunx safeword status --offline` then ran for real and listed what was missing.

## Tests on a Mac

The ten tests for allowed commands failed before the change because the hook denied them.

Two of the 53 related files each had one failure while the machine was busy: a 60-second timeout in `pre-tool-runtime.test.ts` and cut-off output in `codex-stop-retro.test.ts`. Both files passed when run again.
