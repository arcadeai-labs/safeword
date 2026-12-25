# Verify: check-build-before-release (MCR4QJ)

Run on 2026-12-25, 19:21 to 19:27 UTC, with public `main` at `54de35e33` merged in. The branch adds files under `experiments/harbor/` and sets up one opt-in install test. It changes nothing in Safeword itself.

## Verify Checklist

**Test Suite:** ✓ 146/146 tests pass (6 skipped) in the offline Harbor suite, plus 7 of 7 Node tests. The full CLI suite passed on `main` at `54de35e33`; the only CLI file this branch changes is an opt-in test that the suite skips
**Gherkin:** ⏭️ Skipped — no scenario or product code changed
**Build:** ⏭️ Skipped — test tooling has no build step
**Lint:** ✅ Clean (Ruff, ESLint and Prettier on the changed files)
**Typecheck:** ✅ Clean
**Scenarios:** ⏭️ Skipped — a task ticket has no scenario checklist
**Refactor:** ✅ Completed — the author command is separate from the wrapper that ends planning runs, so both runs share it
**PR Scope:** ✅ Diff matches ticket scope
**Dep Drift:** ✅ Clean (no dependency changed)
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ No new friction. Walked a maintainer from the README section to a verdict; worst step = a build takes 16 to 59 minutes and needs both accounts set up; new steps vs before = two commands before each release
**Surface Evidence:** ✅ In Docker today, the verifier scored an untouched project 0 and a finished one 1. The table below lists the real builds
**Evidence limits:** ⚠️ The builds ran on local 3.0.5 test builds, not on a published version. One build per host shows that the workflow can finish, not how often it does. The real builds were not repeated after merging `main`, because they check a release commit and none exists yet. The opt-in Claude install test last passed on 2026-12-23, 3 of 3, and was not repeated for the same reason

## Real builds

Each host has finished the feature, closed its ticket and been approved by the other provider.

| Host   | Passed runs | Latest pass                                           | Independent approvals |
| ------ | ----------- | ----------------------------------------------------- | --------------------- |
| Codex  | 6, 7 and 8  | 2026-12-25 15:17 UTC, pull request 48 at `9aba526e5`  | 12                    |
| Claude | 6 and 8     | 2026-12-25 17:11 UTC, pull request 48 at `1f1cfc275`  | 15                    |

The earlier failed and inconclusive runs are in the ticket's log. They led to the four fixes in pull request 48, which is merged.

Codex reviewed the change as a different agent and approved it with no findings (review `64af7c96-f93f-4ed2-859a-b05790480960`).

## Fixed after Bugbot's review

Bugbot found that a ticket counted as closed at `phase: done`, even when its status was still `in_progress`. Safeword can refuse to close a ticket at that point, so a blocked close could have passed. A closed ticket now needs `status: done` too. Two tests failed before the fix. On 2026-12-25 at 21:46 UTC all 146 offline Harbor tests passed (6 skipped), and Codex approved the fix with no findings (review `f68c33cf-c859-4ae3-bc6f-a6c311199870`).

The earlier results stand: all five passed builds (Codex 6, 7 and 8, Claude 6 and 8) ended with `status: done`.
