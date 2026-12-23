# Verify — retro-files-to-public-repo (MJ4T14)

Run 2026-12-23 on branch `retro-files-to-public-repo`, cut from public `main` at `b4dfa7d34`, with the change uncommitted in the worktree.

## Verify Checklist

**Test Suite:** ✓ 12427/12427 tests pass (23 skipped). The full run passed 12424; 3 failed under machine load and passed when rerun alone: two in `tests/hooks/lint-go-context.test.ts`, which need the pinned Go 1.25.14 on PATH, and one OpenCode deadline test in `tests/cli-protocol/review-wiring.test.ts`. Targeted retro, wiring and schema run: 707/707 in 23 files.
**Gherkin:** ✅ Acceptance lane passes: 601 scenarios, 12429 steps.
**Build:** ✅ Success.
**Lint:** ✅ Clean (post-edit lint on every changed file).
**Typecheck:** ✅ Clean (`tsc`, Astro check, mypy).
**Scenarios:** ⏭️ Skipped — task ticket, no test-definitions.md. Inline `done_when`: 2/2 met.
**Refactor:** ✅ No change warranted — repository-name substitutions only.
**PR Scope:** ✅ Diff matches ticket scope: `UPSTREAM_REPO` in `packages/cli/src/retro/github-rest.ts`; the shared filing invariant in `packages/cli/src/schema.ts`; the filer agent, retro-filer skill, retro and self-report-filing guides and `retro-filing-gate.ts` templates; `.claude/skills/check-retros/SKILL.md`; their tests; regenerated Codex bundle, historical catalogue, lifecycle fixtures and installed copies (`.safeword/`, `.claude/`, `.cursor/agents/`). Plugin install sources, README links, package metadata and historical records still name ArcadeAI/safeword, as the ticket excludes.
**Dep Drift:** ✅ Clean (no dependency changes).
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation.
**Experience:** ⏭️ N/A — no new step; retro filing now reaches a repository public users can see.
**Surface Evidence:** ⏭️ N/A — no spec surfaces. The REST target is proven by `github-rest.test.ts`; the prompts and stop-hook wording by `retro-filer-agent-defs.test.ts` and `retro-filing-gate.test.ts`.
**Evidence limits:** ⚠️ The 3 load failures above passed alone; CI's test jobs re-run them. No live filing was attempted, because filing posts public issues. `bun audit` reports one moderate advisory (postcss-selector-parser, GHSA-67xj-gfww-g738) that this change does not touch; CI audits at high severity.

**Supply chain:** ✅ No dependency changes. `bun audit` lists one pre-existing moderate advisory; `uv audit` finds none.

## done_when evidence

| Criterion | Evidence | Result |
| --- | --- | --- |
| The retro's REST calls, filer prompts, guides and stop-hook message name arcadeai-labs/safeword, and no retro filing surface still names ArcadeAI/safeword | Six tests failed on the old name, then passed; `git grep` finds ArcadeAI/safeword only in install sources, metadata, the Codex migration backup and the disabled relay's readiness evidence | pass |
| Retro, wiring and schema tests pass, and all 5 generated surfaces are current | 707/707 in 23 files; "All 5 generated surfaces current" | pass |

**Quality review:** Codex (cross-agent). Intake review e1705e25 approved after 80dbe8ab found the check-retros skill. Implement review b04b82d7 approved all 12 hand-edited files; the implement exit is a skip citing it, because this checkout has no base branch that shares history with the public repository.
