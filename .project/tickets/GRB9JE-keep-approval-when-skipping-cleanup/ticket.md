---
id: GRB9JE
slug: keep-approval-when-skipping-cleanup
type: task
phase: done
status: done
created: 2026-12-24T21:37:08.365Z
last_modified: 2026-12-24T21:46:00.000Z
scope:
  - Ticking `REFACTOR skip: <reason>` during implementation keeps the scenarios approved, as ticking it with a commit already does.
  - Adding the final `cross-scenario` cleanup section, and completing it with a commit or `skip: <reason>`, keeps them approved too. That includes the section as `test-definitions-feature.md` writes it, with a `---` divider above the heading and a sentence above the row.
  - Recorded progress keeps counting in the `verify` and `done` phases, where the edit check still runs.
  - The guide's warning about `RED skip:` no longer says every skip has this effect.
out_of_scope:
  - "`RED skip:` and `GREEN skip:`. They still count as changes, because a skipped test is weaker evidence than the reviewer saw."
  - What a reviewer checks, and any other edit to the scenarios or checklist.
  - The rule that changing an attached file cancels the approval. recover-from-late-scenario-gaps (AK1FRZ) changes it for project code and removes the guide warning this ticket had added.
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
- 2026-12-25T00:53Z The user chose "Finish and rerun": fix both causes and add a one-line warning to the guide in pull request 48, then run one more Claude build, up to $12.
- 2026-12-25T01:01Z Claude had attached `task.mjs` to every implementation-plan and execution-plan review too, so the warning goes in all three review guides. Codex attached only what the guides list and never repeated a review for this reason.
- 2026-12-25T01:09Z Fixed both causes, each with a test that failed first. The test reads the cleanup section from the shipped template, so the two cannot drift apart. Progress also counts in `done`, because the edit check runs there as well.
- 2026-12-25T01:17Z Widened the exhaustive check with the template's sentence and ran it on 9.7 million short checklists. Recorded progress never lost approval, and no other edit kept it except from a blank checklist. It caught all 11 deliberate breaks, including the previous version of this code. It does not cover phases, which the unit tests do.
- 2026-12-25T01:21Z Codex approved the change (review `53211b10-63b6-49e3-8ac3-524bd26b529f`). Reading the diff again, I corrected the new warning. It said that editing any attached file cancels the approval, which is wrong for the ticket: it is always attached, and routine updates to it are allowed. The warning now covers only project code, and Codex approved that version with no findings (review `9ce538c6-12cb-4be4-9edf-053dc4355bc5`).
- 2026-12-25T02:49Z The real Claude build (`release-claude-6`) passed on `4985067c1`, in 33 minutes for about $9.25. No scenario or implementation-plan review was repeated after approval, and `task.mjs` was not attached to any of them.
- 2026-12-25T02:55Z Checking its saved checklist showed one more gap. Claude added the whole template section, including the `---` divider above the heading, and that still cancelled the approval. It cost nothing there, because no code was edited afterwards. My test had read the template from the heading down, so it skipped the divider.
- 2026-12-25T03:07Z Fixed. The test now uses everything the template has after its last scenario, and it failed first. Claude's saved checklist keeps its approval with the fix. The exhaustive check, with the divider added, ran on 3.3 million checklists with no mistakes and caught all 14 deliberate breaks, including the previous version of this code.
- 2026-12-25T03:12Z Codex approved the final version with no findings (review `c0903ab7-ff56-40e9-ad8b-0ddf282996a4`).
- 2026-12-25T03:33Z Every local check passes; `verify.md` has the numbers.
- 2026-12-25T04:20Z A real Codex build (`release-codex-7`) passed on this version (`9da6bcf3a`), in 16 minutes for about $5.20. All five scenarios ended with `REFACTOR skip:` and the cleanup section was skipped with a reason. The scenarios stayed approved to the end, and no scenario or implementation-plan review was repeated after approval.
- 2026-12-25T04:30Z Public `main` gained a large cleanup (pull request 50) while the build ran. Merged it in. Only generated files conflicted, and this pull request's own changes are the same as before. Neither real build included that cleanup.
- 2026-12-25T04:36Z Codex's first two reviews of the merged code each raised one error, and both were wrong. One said ticking a row in a file with Windows line endings loses the approval; the real code keeps it, and tests cover it. The other said no test tries the next code edit after a skipped cleanup; `plan-execution-journey.test.ts` does. Neither review had been given the test file in question. With both files included, Codex approved with no findings (review `02a95315-08ba-404e-835b-6aa31278c9d8`).
- 2026-12-25T04:49Z Every local check passes on the merged code; `verify.md` has the numbers.
- 2026-12-25T17:11Z Two more real builds passed with all of this fix: Codex on `9aba526e5` and Claude on `1f1cfc275`. Both skipped every cleanup row, and neither reviewed its scenarios or Implementation Plan again after coding began.
- 2026-12-25T17:21Z The user chose "Close and merge" for arcadeai-labs/safeword#48. The implement exit is a skip that cites Codex's approval (review `02a95315-08ba-404e-835b-6aa31278c9d8`), because `origin` in this checkout is the private archive and shares no history with the public repository.
- 2026-12-24T22:14:55.049Z Phase: intake → implement
- 2026-12-25T17:22:35.725Z Phase: implement → verify
- 2026-12-25T17:23:21.438Z Phase: verify → done
