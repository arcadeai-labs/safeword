---
id: 0B6XJK
slug: prevent-stale-test-passes
type: task
phase: verify
status: in_progress
created: 2026-12-30T22:33:21.202Z
last_modified: 2026-12-30T22:33:21.202Z
---

# Prevent stale dependencies from passing completion checks

**Goal:** Require JavaScript tests to use the installed versions selected by the project before accepting a pass.

**Why:** Ignored node_modules can change while the Git tree and passing cache record remain unchanged.

## Scope

Check the JavaScript installation used by the resolved test and acceptance commands before the
shared runner can reuse a pass or execute tests. Keep the check local and report a repair.

A pnpm workspace file without a `packages` list selects the root alone. Independent
projects in conventional folders such as `packages/*` need an explicit delegation
or a workspace entry. A delegated script uses its target's installation even
when a preceding command or trailing arguments prevent test deduplication.
The selected root script can delegate with explicit directory and script forms such as
`npm --prefix frontend run test`, including an ignored project or a standalone sibling.
The check does not search outside the project for a parent workspace. Shell directory changes such as `cd frontend`,
indirect delegation through another script, computed directories and
shorthand such as `npm --prefix frontend test` remain outside that parser.

## Out of Scope

Per-command and startup hooks, shell parsing, changing the project installation, publishing,
and changes to non-JavaScript test requirements.

## Done When

Stop and ticket close both refuse a stale or unverifiable installation, including when tests would
exit zero. A clean reinstall allows a new pass and later reuse. Projects without a test command
and unrelated language lanes keep their existing behavior.

## Tests

Use an offline package and the real test-plan resolver. Change the required version and lockfile
without reinstalling or change only the ignored installed version. For each, exercise both gates
with and without a prior pass. Check recovery, missing evidence, workspace resolution and unrelated
projects. Run the shared runner, done gate, integration and smoke tests serially.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-30T22:33:21.202Z Started: Created ticket 0B6XJK
