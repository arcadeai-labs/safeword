---
id: BBCQN9
slug: resume-paused-features-after-detours
type: task
phase: done
status: done
created: 2027-01-01T16:13:18.534Z
last_modified: 2027-01-01T16:13:18.534Z
---

# Resume a paused feature after any detour

**Goal:** A paused feature can always be resumed, whatever other tickets the conversation touched.

**Why:** Starting or closing another ticket makes the conversation forget the paused feature, so its planning rules stay off.

**Decision:** The pause note is the only record of which features a conversation paused. `ticket resume` trusts it instead of also requiring the feature to be the current ticket.

**Scope:**

- Resume a paused feature after starting, closing or shelving other tickets.
- Keep more than one paused feature, each resumed by name.
- Drop a feature from the note when it is closed or shelved, so reopening it starts with the rules on.
- Tell the agent which features are paused, in its existing status reminder.

**Out of Scope:**

- Resuming automatically, either when a detour ends or when the paused feature is edited.
- New commands or user-facing prompts.

**Done When:**

- Resuming works after another ticket is started, closed, shelved, or started and then closed.
- Two paused features can each be resumed.
- A feature closed or shelved while paused is gated again when it is reopened.
- The reminder names a paused feature until it is resumed or closed.
- Pause notes written by earlier releases still work, including those under a former Cursor key.

**Tests:** `tests/integration/feature-session.test.ts` and `tests/hooks/quality-state-read.test.ts`, run through the real hooks and CLI, plus the OpenCode observer's host-contract test.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2027-01-01T16:13:18.534Z Started: Created ticket BBCQN9
- 2027-01-01T16:50:22Z Closed. The pause note now owns paused features, so `ticket resume` works after any detour. Evidence is in `verify.md`.
- 2027-01-01T16:51:00.539Z Phase: intake → done
