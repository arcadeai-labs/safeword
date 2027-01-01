---
id: JQN0WY
slug: preserve-edits-on-retry
type: feature
phase: intake
status: in_progress
scope:
  - Retry completes unfinished work without overwriting later edits
out_of_scope:
  - Reporting injected regressions as defects in released builds
done_when:
  - Assert which file action completed before retrying a partial update
  - Keep a later edit and finish the missing or stale sibling without duplicate effects
  - Preserve edited workflows during opt-out and confirm preview agrees with apply and repeated execution
product_plan_contract: v1
parent: P5PCW1
parent_job: protect-safeword-guarantees.TBU1
milestone: M2
created: 2026-12-22T04:43:28.134Z
last_modified: 2026-12-22T04:44:17.912Z
---

# Preserve team edits when updates resume

**Goal:** Verify interrupted upgrades and opt-outs, version pins, previews, and recovery of either missing or stale files.

**See:** [spec.md](./spec.md) for personas, jobs-to-be-done, and outcomes.

## Evidence and acceptance checks

The retry suites initially tested stale siblings and intervening edits separately. They missed a seeded overwrite when a second file was absent. Worked examples caught it three times but preview coverage dropped to one in three. The opt-out cases still missed stale edits and partial removal.

Start with `stop; created A; expect B absent; put A changed; upgrade; expect A changed; expect B current`. Repeat with stale pins and check preview before applying. Complete setup before interrupting removal. Confirm a remaining stock file is removed on retry, an edited stale file survives and re-enabling restores missing work. Use the [engine fixtures](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/fixture.js) and [single-fault witnesses](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/cases.py).

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-22T04:43:28.134Z Started: Created ticket JQN0WY
- 2026-12-22T04:44:17.912Z Linked findings and acceptance checks to [P5PCW1](../P5PCW1-protect-safeword-guarantees/ticket.md).
