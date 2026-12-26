# Verify: Keep automatic updates that worked (F5MYF7)

Checked on 2026-12-26 on `fix/keep-working-auto-updates` at `783e0ae791`, which is public `main` at `0d286e2369` plus this change.

## Verify Checklist

**Test Suite:** ❌ 1 failure, which also fails on `main` on this Mac. The other 13,787 CLI tests pass (18 skipped), some of them only on a rerun. See Evidence limits.
**Gherkin:** ✅ Acceptance lane passes, 551 of 551 scenarios
**Build:** ✅ Success
**Lint:** ✅ Clean
**Typecheck:** ❌ 9 errors in Python test helpers, already on `main`. TypeScript is clean.
**Scenarios:** ⏭️ Skipped — a task with inline tests
**Refactor:** ✅ No change warranted — one small function beside its only caller
**PR Scope:** ✅ Diff matches ticket scope
**Dep Drift:** ✅ Clean, no dependency changes
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ No new friction. Walked someone on an old project through opening Claude after a release; worst step = reloading Claude and restarting Codex, which the message now names; new steps vs before = 0
**Surface Evidence:** ✅ 2/2 affected surfaces have recorded proof
**Evidence limits:** ⚠️ See below

## Evidence limits

- The full run had 9 failures and took 67 minutes, with other sessions running tests on the same Mac.
  - Five were in `headless-qualification.test.ts`, which refuses to run with uncommitted changes. They pass now that the fix is committed.
  - Two were timeouts in `propagation-cursor-cli-policy.test.ts`. They pass on a rerun.
  - One was a timeout in `propagation-opencode-policy.test.ts`. It timed out again on the first rerun. Run alone, it passes on this branch in 108 seconds and on `main` in 92. Its limit is 120 seconds, so it can time out on a busy machine. One run each is too few to explain the difference.
  - The last is in `codex-startup-essential.test.ts`. It builds a folder path that is too long for macOS, and fails with the same error on `main`. CI runs on Linux, where `main` passes.
- The full suite was not run again in one go after the commit.
- The dependency check reports three moderate notices, already on `main`.
- The trial used a stand-in for `bunx` that runs the local build, because this change is not published.

## Surface evidence

| Affected surface                     | Check                                                                                                  | Result                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| Grok Build plugin                    | Ran the built plugin's session start on a 3.0.3 project with both hosts, only Claude, and only Codex   | Ends on 3.0.4, committed. Without the fix, both hosts go back to 3.0.3      |
| Old projects with their own Claude hook | Ran the hook in a project started on 0.70.0 and moved to 3.0.3                                       | Ends on 3.0.4 and says what to do next. Without the fix it goes back to 3.0.3 |
