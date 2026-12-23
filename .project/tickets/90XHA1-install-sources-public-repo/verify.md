# Verify — install-sources-public-repo (90XHA1)

Run 2026-12-23 on this change merged with public `main` at `7bfb0f299`, which includes arcadeai-labs/safeword PR 13.

## Verify Checklist

**Test Suite:** ✓ 12467/12467 tests pass (21 skipped), rerun after the Codex recovery fix. In the full run 12466 passed and one unrelated test in `closeout-host-adapters.test.ts` hit its 30-second limit while builds and a Docker run shared the machine; that file then passed alone, 29 of 29. Relay 198 passed (1 skipped), collector 153 passed, Harbor 138 run (6 skipped).
**Gherkin:** ✅ Acceptance lane passes: 601 scenarios, 12429 steps, in four parallel shards. The 54 proof-tag tests pass.
**Build:** ✅ Success.
**Lint:** ✅ Clean (ESLint and Gherkin lint).
**Typecheck:** ✅ Clean.
**Scenarios:** ⏭️ Skipped — task ticket, no test-definitions.md. Inline `done_when`: 3/3 met.
**Refactor:** ✅ No change warranted — the user-level move is one helper inside the existing rollback scope, and the preview reuses its check.
**PR Scope:** ✅ Diff matches ticket scope: `profile.ts`, `catalogue.ts`, `operations.ts` and the install preview in `integrations.ts`; Codex plugin metadata and its regenerated runtime; README, docs site and `plugin/README.md` links; this repository's marketplace declaration; install tests, the fake Codex runtime and step fixtures.
**Dep Drift:** ✅ Clean (no dependency changes).
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation.
**Experience:** ✅ No new friction. Walked a developer whose Claude user settings are a linked dotfile naming the old repository through `safeword plan install` and `safeword claude install`; worst step = the existing "restart Claude" at the end; new steps vs before = 0. The preview names the settings change before it happens.
**Surface Evidence:** ✅ 2/2 affected surfaces have recorded proof (below).
**Evidence limits:** ⚠️ Partial failures after the public marketplace is added are covered by reading the code, not by a test for each step; the ticket log says what stays and why a rerun finishes the move. A user-level entry that pins the old repository to a newer version is left in place without a warning. `bun audit` reports one moderate advisory (postcss-selector-parser, GHSA-67xj-gfww-g738) that this change does not touch; CI audits at high severity.

## Surface evidence

| Surface | Proof | Result |
| --- | --- | --- |
| Claude plugin install | `safeword plan install` and `safeword claude install` with the real Claude CLI 2.1.337 and a throwaway `CLAUDE_CONFIG_DIR` whose linked user settings named the old repository, first with an old project entry, then with one already on the public repository, then installing at user scope; `profile-install.test.ts` | Preview named the change; user entry moved through the link with other settings kept; plugin 3.0.4 installed and enabled; a second preview listed no more changes; tests pass |
| Codex plugin install | `safeword codex install` with the real Codex CLI 0.178.0 and a throwaway `CODEX_HOME` registered from the old repository; `migrate-codex-plugin.test.ts` with the fake runtime | Old source replaced and plugin 3.0.4 installed; foreign sources refused; tests pass |

## done_when evidence

| Criterion | Evidence | Result |
| --- | --- | --- |
| A fresh Claude or Codex install adds arcadeai-labs/safeword, and an install registered from ArcadeAI/safeword is replaced by it the next time Safeword installs or updates that plugin | Install tests failed once their fixtures named the new repository, then passed; both real CLI runs above | pass |
| Any other foreign marketplace source is still refused, unchanged | Existing refusal tests pass; a user-level entry pinned to a newer version is left as it was | pass |
| Install, migration and wiring tests pass, and all 5 generated surfaces are current | Full suite above; "All 5 generated surfaces current" | pass |

**Quality review:** Codex (cross-agent). Ticket review 780b2064 approved. Code reviews found a user's newer pin being overwritten and an old user entry left behind when the project was already public; both are fixed. Review 09756fdf found that a user-scope install still stopped on linked settings and that a failed install could omit a finished settings change; both are fixed. Bugbot found that a failed move off the old Codex address printed a recovery command for that address, and Codex review bb8bbca0 asked for the install to carry on when the retry works; both are fixed, and review f7f56f57 approved the result. Every fix has a test that failed first. Two findings about rare partial failures (16ac6657 and 5fc6d663) and one about a newer pin (8ecea07f) are answered in the ticket log without a code change. The implement exit is a skip citing review 50ab4c79, because this checkout has no base branch that shares history with the public repository.
