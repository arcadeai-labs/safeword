---
id: DWGSKA
slug: reopen-closed-tickets
type: task
phase: verify
status: in_progress
created: 2026-12-22T23:59:23.015Z
last_modified: 2026-12-22T23:59:23.015Z
scope:
  - "A ticket.md edit that moves `phase:` from `done` to another phase no longer needs a review stamp for `done`"
out_of_scope:
  - "Every other phase exit, including other backward moves, keeps its current review rule"
  - "Whether review or skip stamps recorded before a reopen still count afterwards; that rule is unchanged"
  - "The planning gates a feature must pass to enter implement"
done_when:
  - "Reopening a closed task to implement or verify is allowed with the review gate on and no done stamp"
  - "Leaving implement after a reopen is still refused without an implement review"
  - "The reopen test fails before the change and passes after it"
---

# Let people reopen a closed ticket without reviewing its done phase

**Goal:** Reopening a closed ticket works in one edit; later phase exits are still reviewed.

**Why:** Reopening is refused with 'Phase done has no independent review stamp', which pushed a session into opening a second ticket (arcadeai-labs/safeword#9).

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-22T23:59:23.015Z Started: Created ticket DWGSKA
- 2026-12-23T00:00:12.058Z Phase: intake → implement
- 2026-12-23T00:10:06.478Z Phase: implement → verify
