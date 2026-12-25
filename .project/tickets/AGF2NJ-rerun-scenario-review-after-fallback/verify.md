# Verification

Checked on 2026-12-24 at 16:33 to 16:54 UTC, on this fix combined with `finish-already-passing-scenarios` (ZT2RJ9). Both release builds have passed since. The latest full run of this pull request, with this fix in it, passed 12,213 unit tests and 551 scenarios on 2026-12-25; `recover-from-late-scenario-gaps` (AK1FRZ) has the details.

## Verify Checklist

**Test Suite:** ✓ 12480/12480 tests pass (21 skipped)
**Gherkin:** ✅ Acceptance lane passes — 601 of 601 scenarios
**Build:** ✅ Success
**Lint:** ✅ Clean
**Typecheck:** ✅ Clean
**Scenarios:** ⏭️ Skipped — a task has no scenario ledger
**Refactor:** ✅ No change warranted — the first fix reuses the existing "review again" result, and the second replaces a list with a shorter rule
**PR Scope:** ✅ Diff matches the two linked tickets. The user asked to combine them
**Dep Drift:** ✅ Clean — no dependency changes
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ Walked a Claude Code user through a scenario review that fell back; worst step = waiting for the second review; new steps vs before = 1 (the rerun), where there used to be a dead end. Checking a review through `npx` now opens the approval question; new steps = 0
**Surface Evidence:** ✅ A real Codex build and a real Claude build passed the release check with this fix, on 2026-12-24 and 2026-12-25. Public CI passed and Codex approved it
**Evidence limits:** ⚠️ The numbers in this list are from 2026-12-24. Two more fixes joined the shared pull request after that, and the later full run above covers all four

## First release builds with this work

Both used a local 3.0.5 build with only the first fix.

- **Claude failed** at scenario approval, because it checked the review through `npx`. The second fix covers this.
- **Codex got past scenario approval** and built the feature, which passes the hidden checks. Its ticket could not close, because three scenarios already passed when first run. ZT2RJ9 covers this.

## Earlier local failures

The first commit's full run on this Mac had 90 failures out of 12,491. macOS scans each new program on first launch, and slow scans pushed tests that start new stand-in reviewers past their time limits. The failures also happened without the fix, public CI passed on that commit, and the run above has none.

## Other checks

- Harbor tests, Gherkin lint and generated files pass. The release snapshot under `plugin/` is unchanged.
- The dependency audit reports one moderate notice, GHSA-67xj-gfww-g738, in a docs-site build library. This change does not touch it, and CI blocks only high-severity notices.
