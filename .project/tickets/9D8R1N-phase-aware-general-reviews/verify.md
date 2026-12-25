# Verify: phase-aware-general-reviews (9D8R1N)

Run on 2026-12-25, 20:04 to 20:26 UTC, on this change combined with `reopen-closed-tickets` (DWGSKA), `truthful-gate-refusals` (P885N1), `unblock-readers-of-dead-end-messages` (S8FARA) and public `main` at `54de35e33`.

## Verify Checklist

**Test Suite:** ✓ 12249/12249 tests pass in one full run of the final code (14 skipped). The host contract tests run in CI, split into 18 jobs
**Gherkin:** ✅ Acceptance lane passes (551 of 551 scenarios)
**Build:** ✅ Success
**Lint:** ✅ Clean
**Typecheck:** ✅ TypeScript is clean. ⚠️ The local Python check reports 9 missing annotations in three test helpers that are already on `main`. This change does not touch them, and CI does not run that check
**Scenarios:** ⏭️ Skipped — a task ticket has no scenario checklist
**Refactor:** ✅ No change warranted — the change adds one paragraph to the general review prompt
**PR Scope:** ✅ Diff matches the scope of the four tickets that land together
**Dep Drift:** ✅ Clean (no dependency changed)
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ No new friction. Walked an assistant through a code review with verification still pending; worst step = the rule only applies when `ticket.md` is given to the reviewer; new steps vs before = 0
**Surface Evidence:** ✅ Real Codex reviews with the old and new prompts, in the table below. The tests confirm that the rule is in the general prompt and in none of the specialist ones
**Evidence limits:** ⚠️ The replays ran on 2026-12-23, before this merge. They were not repeated, because the rule's text is unchanged, though `main` has changed other parts of the prompt since. The samples are small. The dependency audit exits 1 for moderate notices in libraries this change does not touch

## Replays through Codex

| Case                                                    | Rejected, old prompt | Rejected, new prompt       |
| ------------------------------------------------------- | -------------------- | -------------------------- |
| Two code reviews that had really been rejected, rebuilt | 4 of 10              | 0 of 10                    |
| Code review of the Ready check fix                      | 0 of 3               | 1 of 3, for a missing test |
| Pending verification record, two wordings               | 0 of 8               | 0 of 8                     |
| Planted code defect                                     | 3 of 3               | 3 of 3                     |
| Planted false claim                                     | 3 of 3               | 3 of 3                     |

The change in verdict that led to this ticket did not happen again on the pending record, so the replays show no improvement there.

Codex reviewed the merged change as a different agent and approved it with no findings (review `39d50043-6d00-47a2-9f11-e9330dcbbb5a`).
