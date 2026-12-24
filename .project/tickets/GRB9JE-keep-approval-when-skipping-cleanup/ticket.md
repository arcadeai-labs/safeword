---
id: GRB9JE
slug: keep-approval-when-skipping-cleanup
type: task
phase: implement
status: in_progress
created: 2026-12-24T21:37:08.365Z
last_modified: 2026-12-24T21:46:00.000Z
scope:
  - Ticking `REFACTOR skip: <reason>` during implementation keeps the scenarios approved, as ticking it with a commit already does.
  - Adding the final `cross-scenario` cleanup section, and completing it with a commit or `skip: <reason>`, keeps them approved too.
  - The guide's warning about `RED skip:` no longer says every skip has this effect.
out_of_scope:
  - "`RED skip:` and `GREEN skip:`. They still count as changes, because a skipped test is weaker evidence than the reviewer saw."
  - What a reviewer checks, and any other edit to the scenarios or checklist.
done_when:
  - A test shows the real hook allows the next code edit after `REFACTOR skip:`, and it fails without the fix.
  - Tests show skipped RED or GREEN, empty reasons, unknown commits and extra text still count as changes.
  - A real Claude build and a real Codex build finish their scenarios without reviewing approved work again because of a cleanup row.
---

# Keep scenarios approved when a cleanup step is skipped

**Goal:** Ticking the cleanup steps the way Safeword's guide says no longer makes approved scenarios need another review.

**Why:** In both real release builds, one `REFACTOR skip:` row sent the approved scenarios and both plans back through review and used up part of the budget.

## Root Cause

After scenarios are approved, Safeword ignores ticked checklist rows when it checks whether they changed. `beforeTestProgress` in `packages/cli/src/review/ledger-progress.ts` did that only for a row followed by a commit, inside a scenario. `TDD.md` also tells authors to write `REFACTOR skip: <reason>`, and to add a `cross-scenario` section once every scenario is done. Both counted as changes, so the next code edit was refused with "Accepted scenarios are required before execution."

Seen in `release-claude-4` and `release-codex-5` on 2026-12-24, right after each finished its first scenario. Version 3.0.4 has the same code.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-24T21:33Z The user chose "Fix and rerun": fix this in pull request 48, then run both builds again, up to $9 each.
- 2026-12-24T21:37:08.365Z Started: Created ticket GRB9JE
- 2026-12-24T21:43Z While writing the fix, I caught a mistake in it: with the cleanup heading written twice, text after the second one was ignored. Everything after the first heading must now match, and a test covers it.
- 2026-12-24T21:44Z Fixed, with new tests that failed first. The end-to-end test got the same refusal as the real builds without the fix.
- 2026-12-24T21:58Z Codex's review found one more case: a checklist that already ended with a blank line still lost its approval when the cleanup section was added. Fixed, with tests that failed first.
- 2026-12-24T22:03Z Codex's second review asked for proof on scenarios the user has formally approved. Those tests now cover a skipped cleanup and the added section, through the real hook. The two real builds need a release build of this commit, so they run after this review and their results are logged here.
- 2026-12-24T22:05Z Codex's third review found that a comment naming the cleanup section earlier in the checklist hid the real one. The last such heading is now used, and everything before it must match the approved text. A test covers it.
- 2026-12-24T22:10Z Codex's fourth review found that the heading text also matched when joined onto a line of other text. Three findings came from searching text, so the section is now found with the heading parser this file already uses. A new test fails on the old search.
- 2026-12-24T22:14Z Codex approved the fix with no errors (review `cdff44ed-35aa-4b2b-8c83-e05139cf82e4`). Still to do: the two real builds.
- 2026-12-24T23:01Z Checked the rule on 4.5 million short checklists, against the same code with only the commit lookup replaced. Recorded progress never lost approval. No other edit kept it, except when the reviewed checklist was blank. The check caught nine deliberate breaks of the code.
- 2026-12-24T23:09Z The real Codex build passed. Its five `REFACTOR skip:` rows and its `cross-scenario` skip all kept the scenarios approved.
- 2026-12-24T23:40Z The real Claude build stopped at its $9 cap while closing its ticket. Its twelve `REFACTOR skip:` rows did not cost it the approval, but the cleanup section did, so this fix is incomplete. Reproduced both causes in a temporary test: the section as `test-definitions-feature.md` writes it, with a guidance sentence above the row, and any new row or section once the ticket is in `verify`. The exhaustive check missed both because it had neither the sentence nor the phase.
- 2026-12-24T23:40Z The same build lost its approval once more for a different reason. It attached `task.mjs`, the file it was about to write, to its scenario review, so writing the feature made the approval out of date. That rule is deliberate and has a test, but the guide does not warn about it.
- 2026-12-24T22:14:55.049Z Phase: intake → implement
