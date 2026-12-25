# Verify: truthful-gate-refusals (P885N1)

Run on 2026-12-25, 20:04 to 20:26 UTC, on this change combined with `reopen-closed-tickets` (DWGSKA), `phase-aware-general-reviews` (9D8R1N), `unblock-readers-of-dead-end-messages` (S8FARA) and public `main` at `54de35e33`.

## Verify Checklist

**Test Suite:** ✓ 12249/12249 tests pass in one full run of the final code (14 skipped). The host contract tests run in CI, split into 18 jobs
**Gherkin:** ✅ Acceptance lane passes (551 of 551 scenarios)
**Build:** ✅ Success
**Lint:** ✅ Clean
**Typecheck:** ✅ TypeScript is clean. ⚠️ The local Python check reports 9 missing annotations in three test helpers that are already on `main`. This change does not touch them, and CI does not run that check
**Scenarios:** ⏭️ Skipped — a task ticket has no scenario checklist
**Refactor:** ✅ Completed — `checkStamps` returns the accepted reviews and the reason the newest was refused, and `verifiedStamps` now reuses it
**PR Scope:** ✅ Diff matches the scope of the four tickets that land together
**Dep Drift:** ✅ Clean (no dependency changed)
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ No new friction. Walked an assistant from a refused phase change to the next step the message names; worst step = when a review can't be read, one message covers both a slow lookup and a missing record; new steps vs before = 0
**Surface Evidence:** ✅ Run for real in this checkout, whose default branch shares no history with public `main`: the stamp tool now says Git cannot tell what the branch changed, and a ticket path gets an example folder name. The Ready check, phase gate and lockfile messages are covered by tests that run the real hooks and commands
**Evidence limits:** ⚠️ The dependency audit exits 1 for moderate notices in libraries this change does not touch. CI blocks only high ones

## Each promised behavior and its test

| Behavior                                                     | Test                                                                                        |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| Ready check ignores a ticket this checkout doesn't have      | `pr-readiness-delivery-gate.test.ts`                                                        |
| Phase gate says why the newest review stopped counting       | `phase-review-gate.test.ts`, `stamp-rejection-reason.test.ts`                               |
| Implement stamp says when no default branch shares history   | `phase-review-gate.test.ts`, added on 2026-12-25; it fails when the fix is removed          |
| Lockfile review names the branch that shares no history      | `lockfile-packet.test.ts`                                                                   |
| Stamp tool shows an example folder name                      | `review-stamp.test.ts`                                                                      |

Codex reviewed the merged change as a different agent and approved it with no findings (review `39d50043-6d00-47a2-9f11-e9330dcbbb5a`).

## Fixed after Bugbot's review

Bugbot found that the Ready check skipped a ticket that is in this checkout but cannot be read, so another ticket's closing could make the pull request Ready. It now asks for that ticket to be repaired, as it did before this change. The new test in `pr-readiness-delivery-gate.test.ts` failed before the fix. The checklist above is from before this fix. On the fixed code, between 21:48 and 22:05 UTC, all 12250 tests passed in one full run (14 skipped), all 551 scenarios passed, and the other checks gave the same results as before. Codex approved the fix with no findings (review `63fe0b1b-0bab-42af-9c2a-2bd1cb66b382`).
