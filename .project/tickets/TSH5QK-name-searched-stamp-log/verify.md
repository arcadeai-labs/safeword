# Verify — name-searched-stamp-log (TSH5QK)

Run 2026-12-23 on branch `claude/stamp-gate-checkout-71a3f9`. The fix is commit `d1ef97c`; the failing test came first, in `1e1bf73`.

## Verify Checklist

**Test Suite:** ✓ 12431/12431 tests pass in the CLI suite, counting a rerun of two files; no single local run was clean. With the fix: retro-relay 198 passed (1 skipped), retro-collector 153/153, CLI 12395 passed, 36 failed (23 skipped). All 36 failures are in `tests/hooks/lint-go-context.test.ts` (2) and `tests/integration/project-pr-ready.test.ts` (34), which this change does not touch. They came from two variables set in the local shell: `GOROOT` pointed at a different Go version than the `go` command, and `pr-ready` refuses to run while `GIT_CEILING_DIRECTORIES` is set. With both unset, the two files pass 64/64.
**Gherkin:** ✅ Acceptance lane passes: 601 scenarios, 12429 steps, plus its proof-tag test file (54/54).
**Build:** ✅ Success locally: website (Astro) build and every package build.
**Lint:** ✅ Clean (eslint and prettier in the pre-commit hook on `d1ef97c`).
**Typecheck:** ✅ Clean (`tsc --noEmit` in all three packages, `astro check`, mypy).
**Scenarios:** ⏭️ Skipped (task ticket, no test-definitions.md). Inline `done_when`: 3/4 met; the fourth also needs public CI, which runs after this file is written.
**Refactor:** ✅ No change warranted. The log path moved into one small helper because two places now need it.
**PR Scope:** ✅ Diff matches ticket scope: `hooks/lib/read-receipt.ts`, `hooks/pre-tool-quality.ts`, one new test file and this ticket. The rest is the installed copies of those hooks, the regenerated Codex bundle and historical catalogue, and regenerated content hashes in four lifecycle fixtures (no `result_sha256` changed).
**Dep Drift:** ✅ Clean. No dependency changed.
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation.
**Experience:** ✅ No new step. Walked a developer through a phase change from another checkout. Worst step: the plan-implementation to plan-execution change, which checks two stamps and can now take over 20 seconds if both lookups are slow. Any other change waits at most about 12 seconds on a CLI that never answers, up from 5.
**Surface Evidence:** ✅ 1/1. The pre-tool hook was run as a real process on two scratch checkouts; results are below.
**Evidence limits:** ⚠️ No single local full run was clean; public CI's full-suite jobs are the single-run proof. The ticket stays open until they pass on `d1ef97c`, and its work log records the result.

**Supply chain:** ✅ Unchanged. `bun audit` lists 1 moderate advisory (`postcss-selector-parser`), below the level CI enforces, on dependencies this change does not touch.

## done_when evidence

| Criterion | Evidence | Result |
| --- | --- | --- |
| A stamp whose only CLI route needs more than 5 seconds to confirm it, within the budget, allows the phase change | New test with a CLI that takes 5.5 s: refused at 5488 ms before the fix, allowed after. By hand: the old hook refused at 5.21 s, the new one allowed at 5.74 s | pass |
| A refused phase change names the stamp log the gate read | New test expects the owning checkout's `.project/skill-invocations.log` in the refusal: failed before the fix, passes after. By hand: named both when the stamp was only in the launch checkout (0.11 s) and when the CLI never answered (12.13 s) | pass |
| Launched for checkout A, the gate decides an edit to checkout B's ticket from B's stamps | New test: B's stamp allows the change, a stamp only in A is refused | pass |
| The phase-gate tests, typecheck and lint pass, generated surfaces are current, and public CI passes on the pull request | Seven related test files pass 152/152; typecheck and lint clean; all 5 generated surfaces current. Public CI: started on `d1ef97c` | local part passes; public CI pending |

**Quality review:** Codex (cross-agent) approved the intake (f22a9adc) and the implementation (28062013, no findings: both hooks, their installed copies and the new test). The gate also needs a review that covers the four regenerated fixture files. Codex exited before returning that one, so Claude, the author, did it in a separate process (c4aab6e3, approved). It is stamped as degraded and is not an independent review. The files Codex approved have not changed since.

**Accepted from that review:** moving from plan-implementation to plan-execution checks two stamps, each with its own 12-second budget. Two slow but successful lookups can hold that one edit for more than 20 seconds. The ticket leaves the total budget out of scope, and the pull request lists this as a risk.
