---
id: ZMCR6P
slug: preserve-tested-pr-head
type: task
phase: intake
status: in_progress
created: 2026-12-28T04:09:20.830Z
last_modified: 2026-12-28T04:09:20.830Z
scope:
  - PR readiness and closeout share one rule - never update, rebase or merge the target into a clean branch just because it is behind.
  - Both ask GitHub for the pull request's real target, merge state and queue state before deciding, with the same query.
  - Gate 7 of the readiness evidence names the target branch, so a pull request that GitHub retargets is rechecked.
  - An authorized merge is submitted once, pinned to the tested commit.
out_of_scope:
  - Enforcing this in a hook. It is guidance for agents.
  - Changing CI triggers or this repository's GitHub settings.
  - The delivery steps that https://github.com/arcadeai-labs/safeword/pull/49 adds to the same readiness guide.
done_when: Both guides carry the same rule and query, a test fails if they drift apart, and a real conflict or a strict up-to-date rule without a queue still leads to an update.
---

# Keep a tested pull request unchanged when the main branch moves

**Goal:** Agents leave a clean, tested pull request alone when its target branch gets new commits.

**Why:** Updating a branch only because it is behind throws away its test results and restarts CI, even though the merge queue tests the combination anyway.

## Tests

- [x] Both guides carry the identical rule and a read-only query with every field the rule uses.
- [x] Closeout stops when gate 7 does not name the current target branch, and pins the merge to the tested commit.
- [x] The readiness evidence format asks for the target branch in gate 7.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-28T04:09:20.830Z Started: Created ticket ZMCR6P
- 2026-12-28T04:30:00.000Z Codex quality review `5f5a7d0f-e54e-4dfb-b2be-a5a6da2c85f3` approved the change.
- 2026-12-28T04:52:00.000Z Left out a paid test that asked a small Claude model to choose an action. The guides' wording is covered by the ordinary tests.
- 2026-12-28T04:52:00.000Z The user asked to keep this a draft until https://github.com/arcadeai-labs/safeword/pull/49 lands, because both edit the readiness guide.
