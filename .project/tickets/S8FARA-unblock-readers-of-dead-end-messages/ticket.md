---
id: S8FARA
slug: unblock-readers-of-dead-end-messages
type: task
phase: done
status: done
created: 2026-12-23T01:25:51.421Z
last_modified: 2026-12-23T01:25:51.421Z
scope:
  - "Replace the messages the user approved on 2026-12-23 (the 39 serious entries of the message review) with text that names what happened and a step that works. The OpenCode ones are left out, because pull request 44 replaced that integration and its messages"
  - "Where the same text appears at sibling call sites, change it there too"
  - "The Claude cleanup record error names the record's path, which needs the path passed to it"
  - "Tests, feature files and docs that quote the old text follow it"
out_of_scope:
  - "The 286 medium and minor rewrites"
  - "What any gate allows or refuses, exit codes, finding codes and machine-readable next actions"
  - "Connecting Linear"
done_when:
  - "Each old text in scope is gone from source and its replacement is present"
  - "Regression tests that fail before the change prove the review-recording command names the review ID, table errors quote a header the validator accepts, and the cleanup error names its file"
  - "The affected tests pass and generated copies are in sync"
---

# Give people a next step that works when Safeword blocks them

**Goal:** The messages that blocked or misdirected readers say what happened and name a step that works.

**Why:** Fresh readers got stuck on many of these messages, and following several of them exactly led back to the same message.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-23T01:25:51.421Z Started: Created ticket S8FARA
- 2026-12-23T01:27:45.336Z Phase: intake → implement
- 2026-12-23T01:40:00.000Z RED: 20 new or updated tests failed on the old wording for the expected reasons; 272 others passed.
- 2026-12-23T01:46:00.000Z GREEN: 1366 of 1378 affected tests passed (9 skipped). The 3 failures checked for old text; they pass after being updated.
- 2026-12-23T02:00:00.000Z Four approved texts were adjusted for accuracy: the unsuccessful-search table quotes its exact separator row, "no tracker" suggests github only, and the architecture-review and Claude recovery messages keep "gate" and "recovery conflict" because a test and the adjacent instruction use those words.
- 2026-12-23T02:00:00.000Z Scenario tests: the same 10 of 148 fail with and without this change, by name. Their cause was not investigated.
- 2026-12-25T19:24:00.000Z Merged into public `main` (54de35e33) with tickets DWGSKA, P885N1 and 9D8R1N, to land through pull request 46. Pull request 44 had replaced the OpenCode integration, so the OpenCode messages and their tests were dropped. It had also moved the architecture review message to `architecture-review-gate.ts`, which now has the new text. Every command the messages name still exists on `main`, and a search found none of the old texts in scope.
- 2026-12-25T19:37:00.000Z Two messages had gone out of date with `main` and were corrected. Continuing a review also works from Antigravity. A proof can now rest on a quality review, so a missing one gets the command to run it (Codex found this, bd23fdda; the test failed first). The code around every other message was compared with `main`, and none of the others needed a change.
- 2026-12-25T19:31:40.466Z Phase: implement → verify
- 2026-12-25T20:04:00.000Z Codex found that the quality review command broke on a file name with a space (1a56e855). It is now built by `retryCommand`, like the other review commands; the test failed first. Added a test for the decisions table header. All 39 approved messages were compared with the merged code: 33 are in, and the 6 OpenCode ones are left out (`message-inventory.md`).
- 2026-12-25T20:27:28.268Z Phase: verify → done
