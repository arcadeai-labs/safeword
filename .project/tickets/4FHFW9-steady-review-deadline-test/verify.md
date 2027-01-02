# Verify: steady-review-deadline-test (4FHFW9)

**Test Suite:** ⏭️ The full suite was not run locally. CI runs it on the pull request, which cannot merge until it passes
**Gherkin:** ✅ All 37 runnable scenarios in `reliable-reviews-for-real-packets.feature` pass. CI runs the whole acceptance lane
**Build:** ✅ The CLI builds
**Typecheck:** ✅ Clean
**Lint:** ✅ ESLint and Prettier pass on the changed file
**Scenarios:** ⏭️ Skipped: task ticket, no test-definitions.md
**Quality review:** ✅ Independent Codex review approved with no findings (review 66b87ea0)
**PR Scope:** ✅ One step-definition file and this ticket
**Dep Drift:** ✅ Clean: no dependencies added

## Evidence

All runs were on a 4-core server that other sessions were using. "Load" is the one-minute load average.

| Scenario version | Code                                 | Load      | Result                       |
| ---------------- | ------------------------------------ | --------- | ---------------------------- |
| Old              | `main`, unchanged                    | 7 to 9    | 3 of 5 passed, 4.1 to 5.4 s  |
| New              | `main`, unchanged                    | 6 to 15   | 7 of 7 passed                |
| New              | Configured deadline ignored on purpose | about 8 | 1 of 1 failed, as intended |

For the last row, `reviewTimeoutMilliseconds` was changed in a throwaway copy to ignore `SAFEWORD_REVIEW_TIMEOUT_MS`.
The first attempt then used the whole 30-second run, and the assertion that a second attempt started failed.

**Evidence limits:** The scenario no longer measures the exact 3 seconds. `attempt-deadline.test.ts` checks how the
configured value is read. The scenario now takes about 7 seconds instead of 4, and up to 10 on a busy machine.
