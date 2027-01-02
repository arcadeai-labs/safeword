---
id: GM483T
slug: protect-pending-verification
type: task
subtype: bug-investigated
phase: done
status: done
created: 2027-01-01T16:13:18.041Z
last_modified: 2027-01-02T07:04:49.000Z
scope:
  - Protect pending ticket checks at the Claude and Codex Stop hooks and coordinate updates to the same session file.
  - Detect unreadable evidence, damaged state, failed saves and ticket or verification evidence changes during a check.
out_of_scope:
  - Batching, parent navigation changes, new skill requirements, reconstructing lost data and changes to release snapshots.
done_when:
  - An absent session file remains normal. Damaged state is preserved and cannot silently satisfy a pending check.
  - Failed reads and saves give a recovery action. If adding a closure fails, the observer warns immediately and retains the unsaved ID for Stop to recover and check. Until the state can be saved, Stop blocks. If no storage is writable the observer must report that the edit needs to be retried after repair.
  - Interrupted and competing writes preserve the previous valid file and unrelated pending entries. Never hold a lock during tests.
  - A changed ticket, verification report or scenario ledger stays pending until a fresh check. A successful retry clears only the checked entry.
---

# Keep pending verification visible when evidence cannot be saved or read

**Goal:** Block completion with a recovery action when a pending check cannot be read, trusted or saved.

**Why:** Claude and Codex can finish silently with corrupt or unsaved closure state, and a ticket can change during verification.

## Root Cause

The observer and Stop could overwrite one another’s pending checks, and readers treated damaged data as an empty session. Claude can keep two files for one session. Keeping only the newest loses pending tickets in the older one.

The first repair added a private lock that discarded the original error when it threw. The release check reproduced the `preserve-caught-error` failure on `06cdf269`. Main now provides a shared session lock and atomic writes. The repair uses both.

## Tests

- Run both Stop hooks in disposable projects with absent, truncated and unwritable state and unreadable reports. Inspect the decision, repair the input and check the saved IDs after retry.
- Change a task into a feature and change evidence during tests. Require a fresh decision. Have the test command close another ticket through the real observer. Assert that the new ID is saved before the command returns and remains pending after the first passes.
- Send real closing edits to both host paths with read-only state. Require the observer warning, Stop refusal, then repair and verify that the recovered ticket still needs its report before clearing. Exercise competing writers and an interrupted save.
- Try truncated JSON, a non-object root and invalid pending lists through Stop and the writer. Require an actionable block and unchanged original bytes. Close a ticket while the file is truncated. Repair the original bytes and require Stop to check the new ID too. Deny all storage and require a warning to repeat the closing edit after repair. A damaged Codex sibling must identify its checkout.
- Keep ordinary sessions, valid closure, reopened tickets, independent sessions and linked worktrees working.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2027-01-01T16:13:18.041Z Started: Created ticket GM483T
- 2027-01-01T16:15:30.000Z Intake review `53d81ed7-8053-46df-b3a4-0735385c4953` identified lost closure records and parseable malformed state. Added recovery and preservation tests.
- 2027-01-01T16:18:39.000Z Review `89ccfcc8-fcb6-4e1e-b49d-af9cf5c83fb3` added explicit checks for damaged and unavailable storage and lock timing. Updated base to main at acd1615c.
- 2027-01-01T16:19:27.000Z Independent intake approved `3c1cb393-4591-4e1b-922c-04e69d416edc`. Exercise ticket, report and scenario ledger changes separately.
- 2027-01-01T21:24:49.000Z Regression tests at `39afd8b7` initially failed 28 of 31 selected cases. Shared state protection at `57786daa` passed 74 tests. Integrated pause/resume changes from #137 at `1d1877ca`. Tests now cover status and phase finishes, damaged bindings, pauses, linked worktree discovery and recovery. All 149 focused tests and five generated checks passed. Independent review `5276101b-43c5-4c23-869d-2f196866cb7a` approved the implementation.
- 2027-01-01T22:38:39.000Z Reviewed failure record `86bcbe0b-82fe-4d70-8c54-2d59038bbad0` for `9781cb7e`. Return to implementation to fix the UID-dependent fixture and two false blocks on Git metadata outside a repository. The Harbor type errors affect unchanged files.
- 2027-01-01T22:47:06.000Z Independent review `5e4e10e9-3a2e-45e6-a48f-63c7e482bb9e` approved the repair. All 215 focused tests passed. Empty and config-only .git directories no longer cause false blocks. The tests now block lock and recovery paths structurally. One read-only pause-note case explicitly skips under root.
- 2027-01-02T01:41:11.000Z Verified `d186dc7c` on main `222fe71f` with 2,127 local passes, seven skips and 215 focused passes. Combined check `1055cb75` passed 258 focused tests and the separate Harbor checks. Independent verification review `e7df4f33-6b79-40b2-9440-55e8b5c12f57` approved the report. Full and acceptance checks await CI.
- 2027-01-02T07:04:48.000Z Merged main at `dd55a8f7` locally. Review `99263f87-d769-470e-9e20-beacf2da267b` found a damaged Claude sibling could disappear and an unsafe ticket ID could be saved. Reproduced both before repairing them. Tests now require preservation of the damaged file. Separate faults exercise crash reporting.
- 2027-01-02T07:04:49.000Z Follow-up tests reproduced duplicate verification after a failed pause-note move, an unlocked read during consolidation, and a later unreadable ticket undoing the first pass. All 239 focused tests and four release tests passed after repair. Both generated plugin bundles kept the damaged ticket pending while clearing the first. The Codex bundle also blocked an unreadable active ticket on a normal Stop.
