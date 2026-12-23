---
id: S8FARA
slug: unblock-readers-of-dead-end-messages
type: task
phase: implement
status: in_progress
created: 2026-12-23T01:25:51.421Z
last_modified: 2026-12-23T01:25:51.421Z
scope:
  - "Replace the 39 messages the user approved on 2026-12-23 (serious entries of the message review) with text that names what happened and a step that works"
  - "Where the same text appears at sibling call sites, change it there too, and make a message differ between install and uninstall when the working step differs"
  - "The Claude cleanup record error names the record's path, which needs the path passed to it"
  - "OpenCode's blocked-call sentence and the protection check that looks for it share one constant"
  - "Tests, feature files and docs that quote the old text follow it"
out_of_scope:
  - "The 286 medium and minor rewrites"
  - "What any gate allows or refuses, exit codes, finding codes and machine-readable next actions"
  - "Connecting Linear"
done_when:
  - "Each of the 39 old texts is gone from source and its replacement is present"
  - "Regression tests that fail before the change prove the review-recording command names the review ID, table errors quote a header the validator accepts, OpenCode uninstall names a way out, and the cleanup error names its file"
  - "The affected tests pass and generated copies are in sync"
---

# Give people a next step that works when Safeword blocks them

**Goal:** The 39 messages that blocked or misdirected readers say what happened and name a step that works.

**Why:** Fresh readers got stuck on many of these messages, and following several of them exactly led back to the same message.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-23T01:25:51.421Z Started: Created ticket S8FARA
- 2026-12-23T01:27:45.336Z Phase: intake → implement
- 2026-12-23T01:40:00.000Z RED: 20 new or updated tests failed on the old wording for the expected reasons; 272 others passed.
- 2026-12-23T01:46:00.000Z GREEN: 1366 of 1378 affected tests passed (9 skipped). The 3 failures checked for old text; they pass after being updated.
- 2026-12-23T02:00:00.000Z Four approved texts were adjusted for accuracy: the unsuccessful-search table quotes its exact separator row, "no tracker" suggests github only, and the architecture-review and Claude recovery messages keep "gate" and "recovery conflict" because a test and the adjacent instruction use those words.
- 2026-12-23T02:00:00.000Z Scenario tests: the same 10 of 148 fail with and without this change, by name. Their cause was not investigated.
