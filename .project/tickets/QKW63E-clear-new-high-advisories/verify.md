# Verify — clear-new-high-advisories (QKW63E)

Run 2026-12-22 on branch `restore-public-baseline`. The fix is commit `7f04aa750`: two root `overrides` in `package.json` and the matching `bun.lock` refresh.

## Verify Checklist

**Test Suite:** ✓ Full suite passes in one run in each of public CI's test jobs on `7f04aa750` (Node 22 and Node 24). Locally on `7f04aa750`: retro-relay 198/198, retro-collector 153/153, CLI 12408 passed and 1 failed (23 skipped). The failure, `tests/go-lint/lifecycle.test.ts` "cleans the exact config and linter child on SIGHUP", checks Go lint child-process cleanup after a hang-up signal and passes 14/14 when its file is rerun alone.
**Gherkin:** ✅ Acceptance lane passes in public CI's test jobs on `7f04aa750`, which run it with the suite.
**Build:** ✅ Success locally: website (Astro) build and every package build.
**Lint:** ✅ Clean (pre-commit hooks on `7f04aa750`; public CI lint passed on `7f04aa750`).
**Typecheck:** ✅ Clean (`tsc --noEmit`, mypy).
**Scenarios:** ⏭️ Skipped (patch ticket, no test-definitions.md). Inline `done_when`: 3/3 met.
**Refactor:** ✅ No change warranted. Two lines in an existing overrides list.
**PR Scope:** ✅ Diff matches ticket scope: `package.json` gains `domutils: 4.1.2` and `es-toolkit: 1.54.0` under `overrides`; `bun.lock` moves domutils 3.2.2 → 4.1.2 (with its dom-serializer 3.2.0, domhandler 6.0.1, domelementtype 3.0.0 and entities 9.0.0) and es-toolkit 1.50.0 → 1.54.0; plus this ticket. No direct dependency changed and no advisory was ignored.
**Dep Drift:** ✅ Clean. Both are transitive dependencies pinned through the existing overrides list.
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation; follows the existing overrides list (for example `css-what`, pinned past css-select's own range).
**Experience:** ⏭️ N/A — not persona-facing.
**Surface Evidence:** ⏭️ N/A — no product surface changes.
**Evidence limits:** ⚠️ No single local full run was clean; public CI's full-suite jobs are the single-run proof.

**Supply chain:** ✅ `bun audit --audit-level high` with CI's ignore list: before the fix 2 high (GHSA-42h4-gpjh-8xhf domutils, GHSA-mc5p-3gj7-h877 es-toolkit), exit 1; after, no vulnerabilities in 1164 packages, exit 0. Public CI's Dependency audit passed on `7f04aa750`.

## done_when evidence

| Criterion | Evidence | Result |
| --- | --- | --- |
| Audit with CI's ignore list reports no vulnerabilities | Local `bun audit` exit 0 after the pins; CI Dependency audit passed on `7f04aa750` | pass |
| svgo still optimizes an SVG through css-select on domutils 4; builds, typecheck and full suite pass | `svgo` 4.1.0 run directly with `inlineStyles` and `removeAttributesBySelector`: `g>rect.b{stroke:blue}` inlined onto the rect, `.a` kept in the stylesheet (it matches two elements), `r` removed from `circle.a`. Website and package builds, typecheck pass locally. Full suite: public CI's test jobs on `7f04aa750` passed (Node 22 and 24) | pass |
| Public CI's Dependency audit and Merge ready pass | `7f04aa750`: Dependency audit pass; Merge ready pass | pass |

**Quality review:** Codex (cross-agent). Intake review 550cefcd approved the scope. Implement reviews 08e6b364 and bda1479b asked for the build, typecheck, full-suite and CI results before approving; 83ba91a1 approved with them. The implement exit is recorded as a maintainer-approved skip citing 83ba91a1, because this checkout has no base branch that shares history with the public repository. The review tool could not take `bun.lock` as a target (it diffs lockfiles against the default branch, which this checkout lacks), so Codex reviewed `package.json` with the lockfile diff as context.
