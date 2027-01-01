---
id: 7MD23M
slug: trust-coverage-results
type: feature
phase: intake
status: in_progress
scope:
  - A reported detection requires an observed failure under the intended preconditions
out_of_scope:
  - Changing historical scores, selectively retrying trials or silently resolving the cleanup contract
done_when:
  - Accept valid preconditions while still requiring an assertion after an operation
  - Show the actual applied prefix and distinguish an incorrect setup from a product failure
  - Report ambiguous policy expectations, invalid syntax, budget overflow and clean disagreements separately
product_plan_contract: v1
parent: P5PCW1
parent_job: protect-safeword-guarantees.SWM1
milestone: M3
created: 2026-12-22T04:43:28.240Z
last_modified: 2026-12-22T04:44:17.912Z
---

# Give maintainers reproducible results for interrupted updates

**Goal:** Distinguish invalid checks, ambiguous requirements and incorrect interruption assumptions from defects.

**See:** [spec.md](./spec.md) for personas, jobs-to-be-done, and outcomes.

## Evidence and acceptance checks

The grader rejected initial absence checks even when followed by a valid assertion. Some authors assumed the first operation removed a workflow when it actually created the principles scaffold. Full uninstall expectations were also disputed.

Run [diagnostics](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/diagnostics.py). Verify initial absence followed by an assertion, initial absence alone, a malformed command and the 12-command limit. Compare an empty checkout with a fully initialized one at the first interruption. Keep the [strict baseline](../../../experiments/harbor/reconcile_bench/results.csv) reproducible and version any revised grader.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-22T04:43:28.240Z Started: Created ticket 7MD23M
- 2026-12-22T04:44:17.912Z Linked findings and acceptance checks to [P5PCW1](../P5PCW1-protect-safeword-guarantees/ticket.md).
