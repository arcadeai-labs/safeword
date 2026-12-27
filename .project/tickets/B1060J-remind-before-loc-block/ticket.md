---
id: B1060J
slug: remind-before-loc-block
type: task
phase: done
status: done
created: 2026-12-27T01:59:51.119Z
last_modified: 2026-12-27T01:59:51.119Z
scope:
  - From 400 uncommitted lines of project code, the agent gets one note after the tool call that crosses the line, and another each time the change grows by 200 more lines. Edits stay allowed.
  - Edits are blocked at 1,200 uncommitted lines.
  - A commit, or shrinking the change below 400 lines, starts the notes over. Merges, rebases, cherry-picks and reverts still get neither notes nor blocks.
  - A Codex patch that touches several files keeps every message those files produce.
out_of_scope:
  - Continuing the agent's turn at Stop to ask for a commit. It adds a turn to every reply over 400 lines and presses the agent to commit work the user may want to see first.
  - Guessing from shell commands and their output that tests just passed.
  - Making the two limits configurable.
  - Counting untracked files, which the line count has never done.
done_when: At 420 uncommitted lines the next edit is allowed and the agent has seen one note naming the size and both limits; at 1,250 the next edit is denied; the messages, guide and docs state the new limits; regression tests failed before the change.
---

# Let agents finish a change before asking them to commit

**Goal:** Remind the agent to commit from 400 uncommitted lines and block edits only at 1,200, so a change can reach a working point before it is committed.

**Why:** The hard block at 400 lines lands mid-change and pushes agents into committing half-finished or failing work.

## Tests

- [x] No note at 399 lines.
- [x] One note at 400, silence on the next edit, another only after 200 more lines.
- [x] Notes start over after a commit and after the change shrinks below 400.
- [x] No note while a merge is in progress.
- [x] Edits allowed at 1,199 lines, denied at 1,200.
- [x] A phase review and a commit note from the same Codex patch both reach the agent.
- [x] The repeated-block suggestion names the 1,200 limit.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-27T01:59:51.119Z Started: Created ticket B1060J
- 2026-12-27T02:06:00.000Z Nine tests failed for the missing behavior before the change. Fixtures that meant "over the block" moved from 450 or 500 lines to 1,250, so the exemption tests still prove something.
- 2026-12-27T02:08:00.000Z Reworked the idea from an October branch, `loc-gate-graduated-nudge`. Left out its Stop prompt and its passing-test detection.
- 2026-12-27T02:09:00.000Z The Codex adapter forwarded only the first message from a patch, so a commit note could have hidden a phase review. It now forwards all of them.
- 2026-12-27T02:13:00.000Z Codex quality review `1359f806-93ad-4020-98b3-cc24e4447741` approved the change with no findings.
- 2026-12-27T14:43:00.000Z CI passed on pull request 77. The user confirmed 1,200 as the limit and gave the go-ahead to close this, mark the pull request Ready and merge it.
- 2026-12-27T14:43:33.581Z Phase: intake → done
