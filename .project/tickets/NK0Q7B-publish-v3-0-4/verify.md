# Verify — publish-v3-0-4 (NK0Q7B)

Run 2026-12-22 on branch `release-v3.0.4` (arcadeai-labs/safeword#5). The bump is commit `59b3c780d` on `main` at `b4dfa7d34`. The bump changes no source; it rebuilds the Codex bundle and Claude plugin snapshot from `main`, so the release ships `main`'s source as it stands.

## Verify Checklist

**Test Suite:** ✓ 89/89 tests pass locally on `59b3c780d`: release-gate tests 84/84 (13 files) and the Codex headless-activation test 5/5. Released behavior: public CI on `977ace0f4`, whose tree is identical to `main` at `b4dfa7d34`, passed the full suite in both test jobs (Node 22 and Node 24).
**Gherkin:** ✅ Acceptance lane passes in public CI on `977ace0f4` (same tree as `main`), in both test jobs.
**Build:** ✅ Success locally: `fix:generated-surfaces` rebuilt the Codex bundle and Claude plugin snapshot, and all 5 generated surfaces are current.
**Lint:** ✅ Clean (pre-commit hooks on `59b3c780d`).
**Typecheck:** ⏭️ Skipped — no typed source changed (version strings and generated bundles only).
**Scenarios:** ⏭️ Skipped (patch ticket, no test-definitions.md). Inline `done_when`: 2/2 met.
**Refactor:** ✅ No change warranted. Version bump and regenerated carriers only.
**PR Scope:** ✅ Diff matches ticket scope: version 3.0.4 in `packages/cli/package.json`, `.claude-plugin/marketplace.json` and `packages/cli/codex-plugin/.codex-plugin/plugin.json`; regenerated `packages/cli/codex-plugin/` and `plugin/` carriers; `bun.lock` workspace version; plus this ticket. The bump adds no source change, but the regenerated carriers pick up every source change since npm 3.0.3: arcadeai-labs/safeword#1, arcadeai-labs/safeword#2, and three fixes merged before the export (complete Rust-first installs with missing manifests; keep startup diagnostics and architecture accurate; stop flagging cleanly exiting hooks as failed when they skip their input). The changed plugin hooks match `main`'s templates line for line, and `check:claude-plugin` confirms the snapshot equals a fresh build.
**Dep Drift:** ✅ Clean (no dependency changes; `bun.lock` changes only the workspace version).
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation; follows the documented release procedure (three version sources, then the generated carriers).
**Experience:** ⏭️ N/A — not persona-facing.
**Surface Evidence:** ⏭️ N/A — no product surface changes.
**Evidence limits:** ⚠️ Public CI on the release commit itself runs as a required check after this ticket closes; the merge cannot happen without it. The three pre-export fixes were reviewed and tested in the development history before export, not in this repository's pull requests. The npm publish happens after merge; its result is recorded in the work log. The optional live Codex smoke was not run.

**Supply chain:** ✅ No dependency changes; `bun.lock` changes only the workspace version. Public CI's Dependency audit is a required input to Merge ready.

## done_when evidence

| Criterion | Evidence | Result |
| --- | --- | --- |
| Version sync, Claude plugin release check, 5 generated surfaces and Codex headless-activation test pass | `check-version-sync.ts` exit 0; `check:claude-plugin` "current at 3.0.4"; "All 5 generated surfaces current"; headless-activation 5/5 | pass |
| Release-gate tests pass locally | `test:release` 84/84 (13 files) on `59b3c780d` | pass |

**Quality review:** Codex (cross-agent). Intake review e50c3bfb approved the scope. Implement review e4e9d3de approved the version carriers; the implement exit is recorded as a maintainer-approved skip citing it, because this checkout has no base branch that shares history with the public repository.
