# Verify — install-sources-public-repo (90XHA1)

Run 2026-12-23 on branch `install-sources-public-repo`, cut from public `main` at `ac5479508`, with the change uncommitted in the worktree.

## Verify Checklist

**Test Suite:** ✓ 12441/12441 tests pass (23 skipped). The full CLI run passed 12438 and failed 3, all in files this change does not touch. Rerun as whole files, both passed: two cases in `tests/hooks/lint-go-context.test.ts`, which need the pinned Go 1.25.14 on PATH (the full run lacked it), and one OpenCode deadline case in `tests/cli-protocol/review-wiring.test.ts`, a timing test that ran beside other checks. Relay 198 passed (1 skipped), collector 153 passed, Harbor 138 run (6 skipped).
**Gherkin:** ✅ Acceptance lane passes: 601 scenarios, 12429 steps, in four parallel shards. The proof-tag tests pass.
**Build:** ✅ Success (CLI, relay, collector, website).
**Lint:** ✅ Clean. ESLint ran over the repository without `packages/cli/.public-retro-build-*`, a git-ignored folder left by an interrupted test on this machine.
**Typecheck:** ✅ Clean (`tsc`, Astro check, mypy).
**Scenarios:** ⏭️ Skipped — task ticket, no test-definitions.md. Inline `done_when`: 3/3 met.
**Refactor:** ✅ No change warranted — the user-level move is one helper inside the existing rollback scope.
**PR Scope:** ✅ Diff matches ticket scope: `profile.ts`, `catalogue.ts` and `operations.ts`; Codex plugin metadata and its regenerated runtime; README, docs site and `plugin/README.md` links; this repository's marketplace declaration; install tests, the fake Codex runtime and step fixtures.
**Dep Drift:** ✅ Clean (no dependency changes).
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation.
**Experience:** ✅ No new friction. Walked a developer whose user settings name the old repository through `safeword claude install`; worst step = the existing "restart Claude" at the end; new steps vs before = 0.
**Surface Evidence:** ✅ 2/2 affected surfaces have recorded proof (below).
**Evidence limits:** ⚠️ The Codex move was proven against a fake Codex runtime, not the real CLI. The real Claude CLI runs were made before two later fixes (the pinned-version case and the network-effect report), which only tests cover. `bun audit` reports one moderate advisory (postcss-selector-parser, GHSA-67xj-gfww-g738) that this change does not touch; CI audits at high severity.

## Surface evidence

| Surface | Proof | Result |
| --- | --- | --- |
| Claude plugin install | `safeword claude install` with the real Claude CLI and a throwaway `CLAUDE_CONFIG_DIR` whose user settings named the old repository; `profile-install.test.ts` | User entry moved with other settings kept, project marketplace added from arcadeai-labs/safeword, plugin installed; tests pass |
| Codex plugin install | `migrate-codex-plugin.test.ts` with the fake Codex runtime | Old source replaced, foreign sources refused; tests pass |

## done_when evidence

| Criterion | Evidence | Result |
| --- | --- | --- |
| A fresh Claude or Codex install adds arcadeai-labs/safeword, and an install registered from ArcadeAI/safeword is replaced by it the next time Safeword installs or updates that plugin | Install tests failed once their fixtures named the new repository, then passed; 150/150 in `profile-install.test.ts` and `migrate-codex-plugin.test.ts` | pass |
| Any other foreign marketplace source is still refused, unchanged | Existing refusal tests pass; a user-level entry pinned to a newer version is left as it was (new test, failed first) | pass |
| Install, migration and wiring tests pass, and all 5 generated surfaces are current | Full suite above; "Verified all 5 surfaces" | pass |

**Quality review:** Codex (cross-agent). Ticket review 315801bb approved. Code review da89e327 found the pinned-version case; after the fix, review 50ab4c79 approved all 27 hand-edited files. The implement exit is a skip citing it, because this checkout has no base branch that shares history with the public repository.
