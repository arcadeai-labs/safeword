# Verify — stop-random-test-failures (8FTAG4)

Run 2026-12-22 (Pacific) on branch `fix-flaky-tests`, on macOS. The full run was at 90275eb. Since then the branch merged one commit from `main` (e61c333) and added this ticket; its own code changes are the same.

## Verify Checklist

**Test Suite:** ✓ 12429/12429 tests pass in the full CLI run at 90275eb (23 skipped). On the merged code, the changed test files plus `tests/review/job.test.ts` pass: 441 passed, 1 skipped. Relay 198 passed, 1 skipped; collector 153 passed; Harbor 138 run, 6 skipped, none failed.
**Gherkin:** ✅ Acceptance lane passes (601/601 scenarios at 90275eb).
**Build:** ✅ Success.
**Lint:** ✅ Clean on every changed TypeScript file, on the merged code.
**Typecheck:** ✅ Clean (`tsc` on the merged code; website `astro check` and `mypy` at 90275eb).
**Scenarios:** ⏭️ Skipped (task ticket, no test-definitions.md). `done_when` evidence is below.
**Refactor:** ✅ No change warranted. The repeated first launch of a fake reviewer is one shared helper, `primeFakeReviewer`.
**PR Scope:** ✅ Diff matches ticket scope: `scripts/dev`, its description in `README.md` and `AGENTS.md`, ten test or test-helper files, and this ticket. No shipped CLI code changed.
**Dep Drift:** ✅ Clean. No dependency changed.
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation. Go and Python use the same `mise which` lookup as Bun and Node.
**Experience:** ⏭️ N/A — not persona-facing.
**Surface Evidence:** ⏭️ N/A — no product surface changes. `scripts/dev` was run for real; see below.
**Evidence limits:** ⚠️ One clean full run does not prove the suite will never fail at random again, because these tests still depend on real time. The launcher checks ran on macOS only. The full local suite was not repeated after the merge; CI on the pull request covers the merged code.

## done_when evidence

| Criterion | Evidence | Result |
| --- | --- | --- |
| The launcher tests fail before the Go and Python changes and pass after them | `repo-toolchain.test.ts` failed before each launcher change; all five tests pass now | pass |
| Every changed test file passes, and the full suite passes locally and in CI | Results above. CI passed at 90275eb; the pull request shows CI for the current commit | pass at 90275eb |
| From outside the repository, `scripts/dev` reports the pinned versions | Run from `/tmp` on the merged code: Bun 1.4.4, Node 24.18.1, Go 1.25.14, Python 3.12.14, `GOROOT` empty | pass |

**Supply chain:** ⚠️ `bun audit` exits 1 on one moderate advisory, `postcss-selector-parser` (GHSA-67xj-gfww-g738). `main` has the same dependency files, and CI blocks only high severity. The Python audits are clean.

**Quality review:** Codex (`gpt-6.1-sol`, cross-agent) approved the ticket and the full change with no findings (20b5540d), then approved them again together with this record, also with no findings (4c714ccd).
