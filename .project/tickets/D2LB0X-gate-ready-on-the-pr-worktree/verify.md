# Verify: Ready check looks at the pull request's own checkout (D2LB0X)

Checked on 2026-12-26 on public `main` at `2861cb94c2` plus this change.

## Verify Checklist

**Test Suite:** ✓ 11414/11414 tests pass (14 skipped) in one full run
**Gherkin:** ✅ Acceptance lane passes, 540 of 540 scenarios
**Build:** ✅ Success
**Lint:** ✅ Clean
**Typecheck:** ✅ TypeScript is clean. ⚠️ The local Python check reports 9 missing annotations in three test helpers that are already on `main`. This change does not touch them, and CI does not run that check
**Scenarios:** ⏭️ Skipped — task with inline tests
**Refactor:** ✅ No change warranted — the lookup sits beside its only caller, and one helper reads `( … )` for both the check and the lookup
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
