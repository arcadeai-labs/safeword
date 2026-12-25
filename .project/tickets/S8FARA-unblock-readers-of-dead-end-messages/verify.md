# Verify: unblock-readers-of-dead-end-messages (S8FARA)

Run on 2026-12-25, 20:04 to 20:26 UTC, on this change combined with `reopen-closed-tickets` (DWGSKA), `truthful-gate-refusals` (P885N1), `phase-aware-general-reviews` (9D8R1N) and public `main` at `54de35e33`.

## Verify Checklist

**Test Suite:** ✓ 12249/12249 tests pass in one full run of the final code (14 skipped). The host contract tests run in CI, split into 18 jobs
**Gherkin:** ✅ Acceptance lane passes (551 of 551 scenarios). The 10 scenarios that failed on the old branch pass on current `main`
**Build:** ✅ Success
**Lint:** ✅ Clean
**Typecheck:** ✅ TypeScript is clean. ⚠️ The local Python check reports 9 missing annotations in three test helpers that are already on `main`. This change does not touch them, and CI does not run that check
**Scenarios:** ⏭️ Skipped — a task ticket has no scenario checklist
**Refactor:** ✅ Completed — repeated texts share one constant (`RECORD_PLAN_REVIEW`, `NO_USABLE_DECISION`)
**PR Scope:** ✅ Diff matches the scope of the four tickets that land together
**Dep Drift:** ✅ Clean (no dependency changed)
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ No new friction. Walked a reader from each blocking message to the step it names; worst step = the command that records a review is long and has four values to fill in; new steps vs before = 0
**Surface Evidence:** ✅ Every command the messages name was run with `--help` on this code and exists.
**Evidence limits:** ⚠️ The other messages were checked by tests and by reading the code around them, not by triggering each one by hand. The dependency audit exits 1 for moderate notices in libraries this change does not touch

## Checked again on the pushed commit

On 2026-12-25, between 20:28 and 21:15 UTC, on commit `15c10f20f5`: Safeword's closing check passed for all four tickets, and every GitHub check passed in run 51844795604. An earlier run of those checks was cancelled because it compared the pull request with its old base branch.

## Each promise in the ticket and its proof

| Promise                                                                  | Proof                                                                                                                         |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| The command that records a review names the review ID                     | `phase-review-gate.test.ts`: the refusal contains `write-review-stamp -- --review-id <review_id> --independence`              |
| Table errors quote a header the validator accepts                        | `inspiration.test.ts`: the header quoted in each of the three refusals that quote one is fed back to the validator, which accepts it                         |
| The cleanup error names its file                                         | `cleanup.test.ts`: five damaged records, each named in its error                                                              |
| A stuck checklist update names its lock file                             | `delivery-checklist-update.test.ts`                                                                                           |
| A proof with no current quality review gets the command to run           | `delivery-checklist-cli.test.ts`, with a file name that contains a space; it failed before each of the two fixes                                                                    |
| Each approved message replaced its old text                                           | `message-inventory.md`: all 39 approved messages compared with the merged code. 29 are in, 10 are left out                                                                                   |
| Generated copies are in sync                                             | `check-generated-surfaces.ts` reported all 5 current after the last source change                                             |

The ticket's log records these tests failing on the old wording (2026-12-23, and 2026-12-25 for the quality review one).

## Changed while merging with `main`

- The OpenCode messages are left out, because pull request 44 replaced that integration.
- Four tracker messages were dropped, because pull request 56 removed that feature while this change was waiting to land. No remaining message names anything that pull request removed.
- Continuing a review also works from Antigravity, so that message now lists it.
- A proof can now rest on a quality review. When that review is missing, the message gives the command to run it, built by the same function as the other review commands.

## Notes

Errors about the implementation evidence table quote no header, so the header promise does not apply to them. They point to the template.

Error codes, exit codes and what each gate allows did not change in this ticket.

Codex read every rewritten message in its source as a different agent and approved them with no findings (review `ed886915-3519-4d43-acc9-b926a6547a1e`). It then found that one suggested command broke on a file name with a space (`1a56e855-80b0-4d70-bb5c-d59ec3192587`), which is fixed.
