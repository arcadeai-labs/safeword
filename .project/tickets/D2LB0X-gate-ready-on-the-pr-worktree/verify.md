# Verify: Ready check looks at the pull request's own checkout (D2LB0X)

Checked on 2026-12-26 on public `main` at `0d286e2369` plus this change.

## Verify Checklist

**Test Suite:** ⚠️ 11,919 of 11,920 tests pass in one full run (14 skipped). `isolated-grader-transport.test.ts` missed a two-second time limit on a busy Mac. Run alone, all 18 tests in that file pass. This change doesn't touch it.
**Gherkin:** ✅ Acceptance lane passes, 551 of 551 scenarios
**Build:** ✅ Success
**Lint:** ✅ Clean
**Typecheck:** ❌ 9 errors in three Python test helpers, already on `main`. TypeScript is clean.
**Scenarios:** ⏭️ Skipped — task with inline tests
**Refactor:** ✅ No change warranted — one lookup function beside its only caller
**PR Scope:** ✅ Diff matches the ticket's scope
**Dep Drift:** ✅ Clean, no dependency changes
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ No new friction. Walked a developer with a finished pull request in another worktree through `gh pr ready <number>`; worst step = the branch isn't checked out on this machine, so they must check it out first; new steps vs before = 0 in the pull request's own checkout
**Surface Evidence:** ✅ Checkout lookup run with real `gh`, below
**Evidence limits:** ⚠️ No real pull request was marked Ready through the new check. Not tested on Windows. The dependency check reports three moderate notices already on `main`.

## Real lookups

Open pull request 69 (`fix-rust-go-checks`) in `arcadeai-labs/safeword` was looked up with the real `gh`. Nothing was marked Ready.

| Command names                       | Run from                                   | Checkout judged                      |
| ----------------------------------- | ------------------------------------------ | ------------------------------------ |
| The number                          | A checkout without that branch             | None. The block names the branch     |
| The number                          | A checkout at its latest commit, no branch | That checkout                        |
| The branch                          | A checkout at its latest commit, no branch | That checkout                        |
| The URL                             | A checkout at its latest commit, no branch | That checkout                        |
| A branch checked out elsewhere      | Another checkout                           | The checkout that has the branch     |
| Nothing                             | Any checkout                               | The checkout the command runs in     |
