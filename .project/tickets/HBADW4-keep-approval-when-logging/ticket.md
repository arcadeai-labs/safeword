---
id: HBADW4
slug: keep-approval-when-logging
type: task
phase: implement
status: in_progress
created: 2026-12-27T22:08:45.850Z
last_modified: 2026-12-27T22:08:45.850Z
scope:
  - "A general `quality-review` that was given a `ticket.md` with `--context` stays approved when the only later edits to that ticket are Work Log entries or the bookkeeping fields planning reviews already ignore: `status`, `last_modified`, `phase_anchors`, and `review_dispositions` recorded for other kinds of review"
  - "Every other edit to that ticket still cancels the approval, including its goal, `scope`, `out_of_scope`, `done_when`, `phase`, any unknown field, and any section outside the Work Log"
  - "A `ticket.md` that Safeword cannot read as a ticket is still compared exactly"
out_of_scope:
  - "Files under review, including a ticket passed as the target. Any change to them still cancels the approval"
  - "Planning, scenario and executable RED reviews, which keep their current rules"
  - "Other context files, such as `spec.md` and `verify.md`"
  - "Regenerated files missing from a stamp (the second half of arcadeai-labs/safeword#40). That refusal is about which files the review covered, and it already names them"
  - "New settings, commands or stored review fields"
done_when:
  - "Tests that fail without the fix show an approval survives a new Work Log entry, and the real stamp check accepts that review"
  - "Tests show the approval is still cancelled by a change to the goal, `scope`, `out_of_scope`, `done_when`, `phase`, or a reviewed file, and by any edit to a ticket passed as the target"
  - "In a throwaway project, the real commands go from review to approval, a log entry, the stamp and the phase change without a second review"
---

# Keep an approved review when logging progress in the ticket

**Goal:** Logging progress in a ticket no longer cancels an approved review that only read the ticket as background.

**Why:** Safeword tells agents to log progress in the ticket, then makes them wait for another slow review because they did (arcadeai-labs/safeword#33).

## Decision

**Rule:** An approval survives new Work Log entries and bookkeeping fields on a ticket that was only passed as context; every other ticket edit, including a phase change, still cancels it.

**Cause:** Planning reviews compare the ticket by meaning. A general review has no planning context, so its ticket is compared byte for byte.

**Why `phase` counts:** The general reviewer uses the ticket's phase to decide what evidence is due. At `implement` it is told not to ask for verification records. An approval given then must not stand in once the ticket reaches `verify`. Planning reviewers are not told this, which is why their rule can ignore `phase`.

**Considered and rejected:**

- Reuse the planning rule unchanged. It is the smallest change, but it ignores `phase`.
- Allow only lines added at the end of the log. It needs the reviewed text to be stored, and correcting a typo in the log would still cost a review.
- Copy the rule for older scenario reviews, which keeps notes in the log. That rule was the narrowest repair for the automatic phase line on tickets written before the log was labelled as history. It would not fix this problem.

**Accepted risks:**

- A decision written only in the Work Log does not cancel an approval. The ticket template already says to record decisions above the log, and planning reviews make the same trade.
- An approval given before this update, with a ticket as context, needs one new review if it has not been used yet, because the comparison itself changes.

## Tests

- `packages/cli/tests/review/job.test.ts`: both directions, through the real review status and stamp check.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-27T22:08:45.850Z Started: Created ticket HBADW4
- 2026-12-27T22:09:40.853Z Phase: intake → implement
