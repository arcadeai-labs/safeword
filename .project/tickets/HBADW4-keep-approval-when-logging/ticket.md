---
id: HBADW4
slug: keep-approval-when-logging
type: task
phase: done
status: done
created: 2026-12-27T22:08:45.850Z
last_modified: 2026-12-27T22:08:45.850Z
scope:
  - "A general `quality-review` that was given a `ticket.md` with `--context` compares that ticket by meaning, as planning reviews already do. It stays approved after Work Log entries (lists and paragraphs), changes to the bookkeeping fields `status`, `last_modified`, `phase_anchors` and `review_dispositions` recorded for other kinds of review, and edits that change no content: whitespace, HTML comments, and the phase line Safeword itself appends at the end of the file"
  - "Any change to what the ticket says still cancels the approval, including its goal, `scope`, `out_of_scope`, `done_when`, any unknown field, and text in any section outside the Work Log. So does a change of `phase`, which planning reviews ignore"
  - "A `ticket.md` that Safeword cannot read as a ticket is still compared exactly"
out_of_scope:
  - "Files under review, including a ticket passed as the target. Any change to them still cancels the approval"
  - "Planning, scenario and executable RED reviews, which keep their current rules"
  - "Other context files, such as `spec.md` and `verify.md`"
  - "Regenerated files missing from a stamp (the second half of arcadeai-labs/safeword#40). That refusal is about which files the review covered, and it already names them"
  - "New settings, commands or stored review fields. General reviews start using the existing `plan_fingerprint` field"
done_when:
  - "Tests that fail without the fix show an approval survives a new Work Log entry, and the real stamp check accepts that review"
  - "Tests show the approval is still cancelled by a change to the goal, `scope`, `out_of_scope`, `done_when`, `phase`, or a reviewed file, and by any edit to a ticket passed as the target"
  - "A review whose files have not been edited reads the same in this version and in released ones, so an update does not cancel it"
  - "In a throwaway project, the real commands go from review to approval, a log entry, the stamp and the phase change without a second review"
---

# Keep an approved review when logging progress in the ticket

**Goal:** Logging progress in a ticket no longer cancels an approved review that only read the ticket as background.

**Why:** Safeword tells agents to log progress in the ticket, then makes them wait for another slow review because they did (arcadeai-labs/safeword#33).

## Decision

**Rule:** An approval survives logging, bookkeeping and formatting edits to a ticket that was only passed as context; any change to what the ticket says, or to its phase, still cancels it.

**Cause:** Planning reviews compare the ticket by meaning. A general review has no planning context, so its ticket is compared byte for byte.

**Why `phase` counts:** The general reviewer uses the ticket's phase to decide what evidence is due. At `implement` it is told not to ask for verification records. An approval given then must not stand in once the ticket reaches `verify`. Planning reviewers are not told this, which is why their rule can ignore `phase`.

**How it is stored:** The exact fingerprint stays as it was. The comparison by meaning goes beside it, in the field planning reviews already use for this. Released versions know nothing about the second value and compare the first, so they still agree about reviews whose files have not been edited. The delivery checklist, which looks for a current review of its own, accepts either.

**Considered and rejected:**

- Change the stored fingerprint itself. That was the first version. The released Safeword that checks stamps in this repo then called every new review with a ticket as context stale, even with nothing edited.
- Reuse the planning rule unchanged. It is the smallest change, but it ignores `phase`.
- Write a stricter comparison that also counts formatting. It would be a second rule beside the tested one, and its only effect would be to charge a review for edits that change nothing.
- Allow only lines added at the end of the log. It needs the reviewed text to be stored, and correcting a typo in the log would still cost a review.
- Copy the rule for older scenario reviews, which keeps notes in the log. That rule was the narrowest repair for the automatic phase line on tickets written before the log was labelled as history. It would not fix this problem.

**Accepted risks:**

- A decision written only in the Work Log does not cancel an approval. The ticket template already says to record decisions above the log, and planning reviews make the same trade.
- An approval given before this update has no second value, so logging still cancels it. It stands as long as nothing is edited.

## Tests

- `packages/cli/tests/review/job.test.ts`: both directions, through the real review status and stamp check.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-27T22:08:45.850Z Started: Created ticket HBADW4
- 2026-12-27T22:09:40.853Z Phase: intake → implement
- 2026-12-27T22:54Z Reproduced on `3dad6579a` with the real commands: one log line turned an approved review stale, and the stamp and the phase change were refused. The two keep-the-approval tests failed on that code for the same reason. With the fix they pass, and the same walkthrough stamps and advances.
- 2026-12-27T22:54Z Tried two looser versions of the fix. Ignoring `phase`, and ignoring a ticket that cannot be compared, each failed a must-cancel test.
- 2026-12-27T23:05Z Codex asked for changes (review `ecd5d618-f53d-40ec-baf9-7926d9c06172`): the scope said every edit outside the log cancels, but the shared comparison also ignores whitespace, HTML comments and Safeword's own phase line. The scope overstated the rule, so I corrected the scope and the rule above. The code did not change.
- 2026-12-27T23:05Z A second walkthrough used a real Codex review: approved, logged, stamped and advanced on one review, and every must-cancel edit still cancelled it.
- 2026-12-27T23:46Z Codex approved the first version (review `76b78f04-4242-4d8f-bd10-f60cfc437227`), but its stamp was refused as stale with nothing edited. Root cause: this repo runs reviews with its own source and checks stamps with the released 3.0.4, and the first version changed the fingerprint both compare. The exact fingerprint is now unchanged and the comparison by meaning sits beside it. A new test failed on the first version and passes now.
- 2026-12-27T23:46Z Three broken versions of the new fix each failed a test: ignoring `phase`, leaving the delivery checklist on the exact comparison, and not comparing the ticket by meaning. Both walkthroughs passed again, and 3.0.4 now reads the same unedited review as approved. After a log entry 3.0.4 still says stale, so this repo's stamps get the benefit once its released Safeword is updated.
- 2026-12-27T23:46:56.212Z Phase: implement → verify
- 2026-12-28T02:06Z Codex approved the final version (review `0b5f58b2-d6e5-4208-91bf-8175b384f3e9`) and its stamp was accepted. The fix is in `5ffc7f51a2`. Results are in `verify.md`, including one OpenCode test that times out on this Mac with and without the fix.
- 2026-12-28T14:57Z GitHub passed pull request 101 at `e87c42fca2`, including that OpenCode test. The user gave the go-ahead to close this, mark the pull request Ready and merge it once the checks pass.
- 2026-12-28T14:58:00.139Z Phase: verify → done
