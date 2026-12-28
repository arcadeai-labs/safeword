---
id: DE0STQ
slug: require-child-contribution
type: task
phase: done
status: done
created: 2026-12-28T04:09:20.203Z
last_modified: 2026-12-28T04:09:20.203Z
scope:
  - The intake readiness check reports a missing Contribution section for a child feature whose spec has no such heading, the same way it reports an empty one or one still holding template text.
out_of_scope:
  - Judging whether the written contribution is any good. Product Plan review does that.
  - Features without a parent.
done_when: A child spec with no Contribution heading is reported; one with an authored section is not.
---

# Catch a child feature spec that never says what it contributes

**Goal:** A child feature cannot leave intake until its spec says what it adds to the parent feature.

**Why:** A spec with no Contribution heading passes today, because the check mistakes whatever comes first in the file for the missing section.

## Tests

- [x] No Contribution heading is reported.
- [x] An empty section and one still holding template text are reported.
- [x] An authored section passes.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-28T04:09:20.203Z Started: Created ticket DE0STQ
- 2026-12-28T04:10:00.000Z The missing-heading test failed before the change. With no heading, the search result of -1 made the check read from the top of the file, so any opening text counted as the contribution.
- 2026-12-28T04:11:00.000Z Codex quality review approved the change with no findings.
- 2026-12-28T04:52:00.000Z The user asked to port this fix and land it.
- 2026-12-28T04:51:44.880Z Phase: intake → done
