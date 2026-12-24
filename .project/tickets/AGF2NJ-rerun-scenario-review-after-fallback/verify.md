# Verification

Checked before the first commit on 2026-12-24. The ticket stays open until public CI and both release builds pass.

## Verify Checklist

**Test Suite:** ⚠️ Local environment limitation: no single full run was green on this Mac. The full run had 90 failures out of 12,491. Every one of those tests has since passed with the fix, one of them only after its stand-in reviewers were launched once beforehand. Public CI still has to run the full suite.
**Gherkin:** ⚠️ Local environment limitation: 598 of 601 scenarios passed in one run with the fix. Two of the other three passed when rerun. The last (`review-with-the-best-available-agent.feature:82`) timed out again and still needs a pass in CI.
**Build:** ✅ Success
**Lint:** ✅ Clean
**Typecheck:** ✅ Clean
**Scenarios:** ⏭️ Skipped — a task has no scenario ledger
**Refactor:** ✅ No change warranted — the fix reuses the existing "review again" result
**PR Scope:** ✅ Diff matches ticket scope
**Dep Drift:** ✅ Clean — no dependency changes
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ Walked a Claude Code user through a scenario review that fell back; worst step = waiting for the second review; new steps vs before = 1 (the rerun), where there used to be a dead end
**Surface Evidence:** ⚠️ The Claude and Codex builds with this fix have not run yet
**Evidence limits:** ⚠️ macOS scans each new program on first launch, and scans were slow and uneven during these runs, so tests that launch new stand-in reviewers missed their time limits

## Why the failures are not the fix

- Four alternating rounds of the two worst files: 10 failures without the fix and 11 with it.
- `review-candidate-share` "terminates a timed-out reviewer process group" failed 9 of 9 times with the fix and 2 of 5 without it. With each stand-in launched once beforehand, it passed 12 of 12 both ways, at the same speed.
- 19 acceptance scenarios failed only while the working copy sat under `/private/tmp`, where Safeword refuses to run reviewers. They pass with the fix from a normal folder.

## Other checks

- Harbor tests, Gherkin lint and generated files pass. The release snapshot under `plugin/` is unchanged.
- The dependency audit reports one moderate notice, GHSA-67xj-gfww-g738, in a docs-site build library. This change does not touch it, and CI blocks only high-severity notices.
