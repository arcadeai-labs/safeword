---
id: CCS10F
slug: ship-optional-reasoning-skills
type: task
phase: done
status: done
created: 2027-01-02T02:24:40.266Z
last_modified: 2027-01-02T02:24:40.266Z
---

# Let builders check risky rules and find missing cases on request

**Goal:** Ship two optional skills and keep shared reasoning text in sync with its source

**Why:** Example tests can miss interacting rules and retries, and shared text had no drift check

**Out of Scope:** Proving that these skills find more bugs than ordinary prompting, loading them automatically, live checks in every host, a version bump, and the experiment records. The research tickets P5PCW1 and 81QE43 stay open for the evidence questions.

**Done When:** `/formal-methods` and `/scope-discovery` install on every supported host and run only when a user asks. `/figure-it-out` and `/scope-discovery` are built from pinned shared text, and build, pre-commit and CI fail when a built file drifts from it. `/figure-it-out` looks in connected accounts only when the user asks.

**Tests:** `packages/cli/tests/scripts/generate-reasoning.test.ts` covers assembly and drift, and runs the real build command and CI step against a stale template. `packages/cli/tests/scripts/pre-commit-codex-bundle.test.ts` covers the commit hook. `packages/cli/tests/integration/skills-commands-validation.test.ts` and `packages/cli/tests/host-contract/skill-invocation.test.ts` cover the explicit-only settings. Live runs are recorded in `verify.md`.

## Decision

This ticket was written after the work, to separate what ships from the open research. It is a task, so it has no formal
acceptance scenarios.

The full guidance is not loaded into ordinary coding prompts. In the pilot it found no more bugs and cost up to 2.63 times
as much. The baseline already caught every seeded bug, so that pilot could not measure a benefit.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2027-01-02T02:24:40.266Z Started: Created ticket CCS10F
- 2027-01-02T02:30:00.000Z Reread the full diff and found nothing new to fix.
- 2027-01-02T02:31:00.000Z Independent Codex review asked for proof that the build, commit hook and CI call the drift check.
  Added tests that run each one against a stale template. Also fixed an older assertion that looked for "5 generated
  surfaces" and could no longer fail.
- 2027-01-02T02:34:31.200Z Phase: intake → done
