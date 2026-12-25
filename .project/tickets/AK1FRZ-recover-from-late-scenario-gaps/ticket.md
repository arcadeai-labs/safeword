---
id: AK1FRZ
slug: recover-from-late-scenario-gaps
type: task
phase: done
status: done
created: 2026-12-25T15:23:46.538Z
last_modified: 2026-12-25T15:26:00.000Z
scope:
  - Once a feature reaches `implement`, changing project code that a scenario or plan review was only given as background no longer cancels that approval. Any attached file that is not a document counts as code. This covers approved scenario, Implementation Plan and Execution Plan reviews.
  - Moving a feature ticket back to an earlier phase no longer needs a review of the phase it leaves.
  - The three review guides drop the warning not to attach code the feature will change, because it no longer applies.
out_of_scope:
  - Changes to anything under review, or to the ticket, spec, plans, scenarios, checklist or project documents. They still cancel the approval.
  - Code changes before `implement`. They still cancel the approval.
  - Moving forward. Every step still needs its review and approval.
  - Deleting or renaming an attached file. The review can no longer be checked, so it is run again.
  - Reopening a closed task, which arcadeai-labs/safeword#45 covers.
done_when:
  - A test through the real hook allows the next code edit after attached code changes, and it fails without the fix.
  - Tests show a changed scenario, spec, plan or checklist still cancels the approval, and so does changed code before `implement`.
  - A test through the real hook moves a feature back from `implement`, edits its scenarios, and still refuses code until they are approved again.
  - A real Claude build finishes and closes its ticket.
---

# Let builds recover when a late review finds a gap

**Goal:** Writing the feature no longer cancels the scenario or plan approval, and a feature can go back to its scenarios without a review first.

**Why:** A real Claude build got stuck for good: writing the feature cancelled its approved scenarios, and the ticket could not go back to fix them.

## Root Cause

Two rules met in `release-claude-7` on 2026-12-25.

1. A review's approval is tied to the content of every file it was given. Claude gave the scenario reviewer `task.mjs`, the file the feature had to change, so writing the feature made the approval out of date. The next edit was refused with "Accepted scenarios are required before execution." Putting back only the original `task.mjs` made the approval current again.
2. Leaving any phase needs a review of that phase, even when moving back. `TDD.md` says to go back to `define-behavior` when a scenario is wrong, and `phase-provenance.ts` treats moving back as free, but the review check does not. The unfinished code could not pass that review until it was fixed, and it could not be fixed without approved scenarios.

Version 3.0.4 has both rules.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-25T15:21Z The user chose "Fix both": fix both rules in arcadeai-labs/safeword#48, then rerun the Claude build, up to $12.
- 2026-12-25T15:23:46.538Z Started: Created ticket AK1FRZ
- 2026-12-25T15:26Z Checked the saved builds. Reviewers were given `task.mjs` in 25 scenario reviews, 14 Implementation Plan reviews and 13 Execution Plan reviews, so the first fix covers all three.
- 2026-12-25T15:26Z The rule that attached files cancel an approval is deliberate and has tests, and the earlier ticket keep-approval-when-skipping-cleanup (GRB9JE) left it alone. This changes it only for project code, and only once building starts.
- 2026-12-25T15:32:08.244Z Phase: intake → implement
- 2026-12-25T15:37Z Codex approved this ticket's scope (review `7cea0e8c-2a13-4795-b6fe-293f15a3fea4`). Fixed both rules, with tests that failed first. The end-to-end tests go through the real hook. Five deliberate breaks of the new code were each caught by a test.
- 2026-12-25T15:39Z Codex's code review (`42d96da9-4047-4e25-85da-408b7a5b932c`) found that only four language families counted as code, so an attached SQL file still cancelled the approval. Listing languages would always miss some, so the rule now lists documents instead. A test with an SQL file failed first.
- 2026-12-25T15:41Z Codex's second review (`f0932dda-b17f-459e-8fa5-e1952f09577c`) said extra attached scenario files would stop counting. They do count, because `.feature` is on the documents list. The condition now has a name so it reads clearly, and a test proves it for an extra scenario file and a Markdown file.
- 2026-12-25T15:43Z Codex's third review (`688cff03-0a14-4682-9a75-8a8a7ea7b90f`) approved the code with no findings.
- 2026-12-25T15:47Z Public `main` gained arcadeai-labs/safeword#44 while this was in review. Merged it in. Only generated files conflicted, and this change's own code is the same as Codex approved. Feature branches no longer carry a regenerated Codex bundle, so this branch now has `main`'s copy.
- 2026-12-25T16:08Z Every local check passes on the merged code, except for problems already on `main`; `verify.md` has the details. Next is the real Claude build.
- 2026-12-25T16:20Z CI's new host contract tests failed on two things from the earlier fixes here, before any money was spent. Codex's plugin builder turned an in-page link in `TDD.md` into a link to a folder, so the guide now names the section instead. A test pins the failing-test reviewer's instructions, which `finish-already-passing-scenarios` (ZT2RJ9) changed on purpose, so the pin was updated with a note.
- 2026-12-25T17:11Z The real Claude build on `1f1cfc275` (`release-claude-8`) passed: the feature works, its ticket closed, and Codex approved 15 reviews. It took 25 minutes and cost about $6.65.
- 2026-12-25T17:16Z That run did not reach either problem. Claude wrote the feature with shell commands, so the code-edit check never ran afterwards, and it never went back a phase. The tests are the proof for both fixes. It did finish three already-passing scenarios with reviewed breaks (ZT2RJ9).
- 2026-12-25T17:21Z The user chose "Close and merge" for arcadeai-labs/safeword#48. The implement exit is a skip that cites Codex's approval (review `688cff03-0a14-4682-9a75-8a8a7ea7b90f`), because `origin` in this checkout is the private archive and shares no history with the public repository.
- 2026-12-25T17:22:36.753Z Phase: implement → verify
- 2026-12-25T17:23:22.686Z Phase: verify → done
