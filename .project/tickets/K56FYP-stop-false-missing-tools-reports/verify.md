# Verify: stop-false-missing-tools-reports (K56FYP)

**Test Suite:** ✓ 1407/1407 tests pass in the quick subset run by `scripts/dev bun run verify:local`. The 16 test files that mention the test runner were also run: 15 pass. In the other, `tests/commands/project-verify-pass-reuse.test.ts`, one test fails on this Mac. It fails the same way with the code on `main`, and all 17 tests in that file pass when `TMPDIR` is the real path instead of the `/var` link. The full suite is left to pull request CI
**Before the fix:** ✅ All three new cases failed when run against the check on `main`. They pass now
**Real projects:** ✅ `runTests()` on temporary projects gave the right answer each time:

| Project | Failing test prints "404 Not Found" | Test program missing |
| --- | --- | --- |
| npm | failing test | tools missing |
| pnpm monorepo, one package | failing test | tools missing |
| pnpm monorepo, two packages | not run | tools missing |

**Gherkin:** ⏭️ Skipped locally: no feature file or step changed. CI runs the lane
**Build:** ✅ Success
**Lint:** ✅ ESLint passes on the test file. It ignores `templates/`, where Prettier passes
**Typecheck:** ✅ The type checks in `verify:local` pass
**Scenarios:** ⏭️ Skipped: task ticket, no test-definitions.md
**Refactor:** ✅ No change warranted: one condition removed
**PR Scope:** ✅ The check, its installed copy, its tests, the regenerated template digest and this ticket
**Dep Drift:** ✅ Clean: no dependencies changed
**Parent Epic:** N/A
**Experience:** ✅ No new friction. Walked an agent through a failing test that prints a 404: it's now told the test failed, not to install packages. Worst step: a root `make test` with a missing program now says the tests failed, and the agent has to read the "command not found" line. New steps: 0
**Evidence limits:** Yarn wasn't tried
