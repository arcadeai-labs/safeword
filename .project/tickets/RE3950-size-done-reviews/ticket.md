---
id: RE3950
slug: size-done-reviews
type: task
phase: intake
status: in_progress
created: 2026-12-28T04:09:21.484Z
last_modified: 2026-12-28T04:09:21.484Z
scope:
  - A task now meets the same done check a feature already does - /verify and /audit logged in the session. A patch needs neither, nor the verify.md that /verify writes, in Claude, Codex and Cursor alike.
  - /quality-review keeps its trigger of two or more test loops, except that a patch never needs it.
  - The closing message names the reviews that ran. It stays quiet when none were needed.
  - SAFEWORD.md states the rule once, in its Done section. The README and the two review skills match it.
out_of_scope:
  - When that check steps aside. As for features today, it is skipped on the second stop in a row, so an agent is never trapped, and when the host gives no session ID.
  - Checking the session log in Codex and Cursor. They check verify.md instead, for tasks and features alike.
  - Letting Antigravity log reviews. It gives the review helper no session ID, so its tasks close on verify.md and its features keep today's check.
  - The check before a pull request is marked Ready. It still asks every ticket for verify.md, and https://github.com/arcadeai-labs/safeword/pull/49 is rewriting it.
  - Work without a ticket.
  - A threshold based on the number of changed lines.
  - The delivery steps that https://github.com/arcadeai-labs/safeword/pull/49 adds to the same Done section.
done_when: The done check blocks a task that has no audit in the session exactly as it blocks a feature, a patch closes without any review or verify.md, and the closing message names what ran.
---

# Match end-of-work reviews to the size of the change

**Goal:** Patches need no end-of-work reviews; tasks and features need the same two, verify and audit.

**Why:** Small changes pay for reviews they do not need by habit, while a task can close today without an audit.

## Decisions

- The user chose "Task audit always" on December 22: every task gets an audit, with no size threshold.

## Tests

- [x] Tasks and features need verify and audit; several test loops add quality-review.
- [x] A patch needs no reviews, even with several loops.
- [x] A task without an audit in the session is blocked by the real stop hook.
- [x] A task with both passes and the message names them; a patch passes and the message says nothing about reviews.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-28T04:09:21.484Z Started: Created ticket RE3950
- 2026-12-28T04:25:00.000Z The task-without-audit test passed too early because the hook picked an unfinished ticket left by an earlier test. Clearing tickets between tests made it fail for the right reason.
- 2026-12-28T04:30:00.000Z Codex pointed out that patches were still told to run `/verify`, because the hook asked them for `verify.md`. The new patch test failed first, then the hook stopped asking.
- 2026-12-28T04:57:00.000Z A wider test run showed that Codex and Cursor use a second copy of the check, which still asked patches for `verify.md`. A new test failed first, then that copy stopped asking. Two older tests expected a task to close without the audit and now log it.
- 2026-12-28T05:08:00.000Z Running every test that shares those fixtures showed that Antigravity uses Claude's done check but cannot log a review, so its tasks would have been asked for proof they cannot give. The existing Antigravity test failed on this. Its tasks now stay on `verify.md`. Two more older fixtures that close a task now log both reviews.
- 2026-12-28T04:55:00.000Z The user asked to keep this a draft until https://github.com/arcadeai-labs/safeword/pull/49 lands, because both change the Done section.
