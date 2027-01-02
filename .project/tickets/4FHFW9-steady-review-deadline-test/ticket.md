---
id: 4FHFW9
slug: steady-review-deadline-test
type: task
phase: intake
status: in_progress
created: 2027-01-02T16:31:20.463Z
last_modified: 2027-01-02T16:31:20.463Z
---

# Stop a busy machine from failing the review deadline test

**Goal:** The review deadline scenario passes on a busy machine and still fails when the configured deadline is ignored

**Why:** Its 4.5-second wall-clock limit fails the Done gate on a loaded server although the product works

**Out of Scope:** Safeword's deadline code, the wording of the scenario, and the similar 4.5-second limit in `tests/cli-protocol/review-process-cleanup.test.ts`, which has not been seen to fail.

**Done When:**

- The scenario "An explicitly configured deadline replaces the default" passes on a loaded machine.
- It fails when the configured deadline is ignored.
- The other scenarios in its feature file still pass.

**Tests:** The scenario itself, in `packages/cli/features/reliable-reviews-for-real-packets.feature`. `packages/cli/tests/review/attempt-deadline.test.ts` already checks how the configured value is read.

## Decision

The scenario capped the run at 4 seconds and required the command to finish within 4.5 seconds, to show that a 3-second attempt deadline was used. Startup and cleanup take about a second, and longer on a busy machine, so correct runs took 4.1 to 5.4 seconds on `main`.

The scenario now uses the fixture's normal 30-second run and checks that a second attempt started. If the deadline were ignored, the first attempt would use the whole run and no second attempt could start.

Raising the limit was rejected: with the 4-second cap, the test could then pass while the deadline was ignored.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2027-01-02T16:31:20.463Z Started: Created ticket 4FHFW9
