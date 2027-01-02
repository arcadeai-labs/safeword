# Verify: clarify-knowledge-cleanup (F9J180)

Covers pull request #80, code commit `694c126c`, compared with main at `c5728f79`.

## Verify Checklist

**Test Suite:** ⚠️ Local environment limitation: the full local suite did not pass. 12,050 passed, 25 failed, 17 skipped. 20 of the failures also fail on main on this machine, and GitHub passed those suites on the previous head `22ce5b27`. The other 5 (`headless-qualification.test.ts`) refuse to run with uncommitted changes. They fail the same way on main with a dummy edit, and all 9 tests in that file pass once the change is committed. The 91 tests closest to the change pass.
**Gherkin:** ⚠️ Local environment limitation: 460 of 479 scenarios pass. The 19 failures are all in `clarify-review-coverage.feature`, where the same number fail on main on this machine. GitHub's acceptance lane passed on `22ce5b27`.
**Build:** ✅ Success
**Lint:** ✅ Clean (ESLint and Prettier on changed files)
**Typecheck:** ✅ TypeScript clean. ⚠️ mypy reports 12 errors in `experiments/harbor`. This change touches no Python file.
**Scenarios:** ⏭️ Skipped — the ticket was closed on 2026-12-27 without formal acceptance scenarios or a `test-definitions.md`. Regression tests cover the behavior instead.
**Refactor:** ✅ Completed — `694c126c` moves the comment reader into one shared function and removes a redundant check
**PR Scope:** ✅ Knowledge-file preservation, its docs and tests, and the two companion fixes recorded in the ticket
**Dep Drift:** ✅ Clean: no dependencies added
**Parent Epic:** P5PCW1, still in progress. Its ticket arrives in #82, so the links to it do not resolve on this branch until then.
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ No new friction. Walked a maintainer through install, preview and confirmed full uninstall; worst step = copying the plan ID from the preview, unchanged; new steps vs before = 0. The parent's Killer Demo covers interrupted updates, which this change does not touch.
**Surface Evidence:** ✅ 1/1 affected surfaces have recorded proof (below)
**Evidence limits:** ⚠️ The full local suite cannot pass on this machine, so GitHub's checks on the final commit are the authoritative result. #80 must not be marked ready until they pass.

| Affected surface | Proof | Result |
| --- | --- | --- |
| Safeword CLI | Real `install`, `uninstall --full` preview and confirmed uninstall in a throwaway project at `22ce5b27`, and the same on main | The four knowledge files stay byte-identical and are absent from the removal preview. Main lists and deletes all four. |

**Execution plan template:** ✅ A filled template parses. Main rejects it with "table header is invalid".

**Independent review:** ✅ A fresh-context review of `22ce5b27` found nothing blocking. Fixed: the plan digest could read a commented-out example table (regression test failed first), missing comment edge-case tests, a redundant check, a stale website sentence. Left alone: plans copied from the old template still fail to parse, as they do on main. The fixes themselves have not had a second independent review.

**Audit:** Audit passed. Diff scope against `origin/main`: no dependency violations, no findings. Unused-code, duplication and dependency-freshness scans do not run in this scope.
