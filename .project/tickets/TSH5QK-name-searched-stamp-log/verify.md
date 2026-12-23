# Verify — name-searched-stamp-log (TSH5QK)

Run 2026-12-23 on branch `claude/stamp-gate-checkout-71a3f9`, on the code in `ef91467`. This replaces the evidence for `d1ef97c`, which changed after review findings on the pull request. Each behaviour's failing test came first: `1e1bf73`, `bfc2f36`, `ee8abf8` and `2bdf176`.

## Verify Checklist

**Test Suite:** ✓ 12434/12434 tests pass in the CLI suite in one run (23 skipped, 764 files). Also retro-relay 198 passed (1 skipped), retro-collector 153/153, and the harbor Python tests, 138 run (6 skipped). `GOROOT` and `GIT_CEILING_DIRECTORIES` were unset for the run, because this machine's values for them break two unrelated test files.
**Gherkin:** ✅ Acceptance lane passes: 601 scenarios, 12429 steps, plus its proof-tag test file (54/54).
**Build:** ✅ Success locally: website (Astro) build and every package build.
**Lint:** ✅ Clean (eslint and prettier, also in the pre-commit hook on `ef91467`).
**Typecheck:** ✅ Clean (`tsc --noEmit` in all three packages, `astro check`, mypy).
**Scenarios:** ⏭️ Skipped (task ticket, no test-definitions.md). Inline `done_when`: 5/6 met; the sixth also needs public CI, which runs after this file is pushed.
**Refactor:** ✅ No change warranted. The log path moved into one small helper because two places need it.
**PR Scope:** ✅ Diff matches ticket scope: `hooks/lib/read-receipt.ts`, `hooks/pre-tool-quality.ts`, `hooks/codex/pre-tool-quality.ts`, their tests and this ticket. The rest is the installed copies of those hooks, the regenerated Codex bundle, and regenerated content hashes in four lifecycle fixtures (no `result_sha256` changed).
**Dep Drift:** ✅ Clean. No dependency changed.
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation.
**Experience:** ✅ No new step. Walked a developer through a phase change from another checkout. Worst step: a CLI that never answers now holds the edit for about 8 seconds, up from 5, before it is refused. The plan-implementation to plan-execution change checks two stamps, so two slow lookups there can take about 16 seconds.
**Surface Evidence:** ✅ 2/2. The pre-tool hook was run as a real process on scratch checkouts, directly and through the Codex adapter; results are below.
**Evidence limits:** ⚠️ Codex's behaviour when a hook times out was read from its source (0.178.0), not tried in a live Codex session.

**Supply chain:** ✅ Unchanged. `bun audit` lists 1 moderate advisory (`postcss-selector-parser`), below the level CI enforces, on dependencies this change does not touch.

## done_when evidence

| Criterion | Evidence | Result |
| --- | --- | --- |
| A stamp whose only CLI route needs more than 5 seconds to confirm it, within its 8-second limit, allows the phase change | Test with a CLI that takes 5.5 s: refused at 5488 ms on `main`'s code, allowed now. By hand through the Codex adapter: two tickets at 6 s each, both allowed, 12.7 s in all | pass |
| When the lookup for the newest stamp hangs, an older stamp that counts can still be confirmed and allows the phase change | Two tests. One CLI: refused at 12.7 s before the fix, allowed now. Two CLIs that both hang: refused at 12.0 s before, allowed now | pass |
| A Codex patch whose first ticket is refused is answered without looking up the other tickets' reviews | Test: the CLI is never asked about the second ticket (it was before the fix). By hand, two tickets with a CLI that never answers: refused in 8.4 s, against 10.5 s on `main` and 24.4 s in this pull request's first version | pass |
| A refused phase change names the stamp log the gate read | Test expects the owning checkout's `.project/skill-invocations.log` in the refusal: failed before the fix, passes now | pass |
| Launched for checkout A, the gate decides an edit to checkout B's ticket from B's stamps | Test: B's stamp allows the change, a stamp only in A is refused | pass |
| The phase-gate tests, typecheck and lint pass, generated surfaces are current, and public CI passes on the pull request | Full suite, typecheck and lint clean; all 5 generated surfaces current. Public CI had not run on this version when this was written | local part passes; public CI pending |

**Quality review:** Codex (cross-agent) approved the whole hook change, its tests, installed copies and fixtures (0f5dc973, no findings). Two earlier Codex reviews asked for changes that were made: two stuck CLIs using the whole budget (5e794cd6), and stuck tickets adding up in one Codex patch (8823489c).

**Declined, with a reason:** a third Codex review (8d605a7a) asked for a time limit on a whole Codex patch. Three lookups that each succeed in just under 8 seconds, followed by a fourth ticket that should be refused, could pass Codex's 30-second limit and let the patch through. The ticket lists this as out of scope: it is rare, a limit in the shared adapter would cut off OpenCode's 40-minute completion checks, and Codex's `on_failure` hook setting would cover a timeout from any cause.
