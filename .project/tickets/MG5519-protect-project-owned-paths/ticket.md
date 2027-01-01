---
id: MG5519
slug: protect-project-owned-paths
type: feature
phase: intake
status: in_progress
scope:
  - Path ownership takes precedence over identical content
out_of_scope:
  - Changing the default namespace or introducing a new migration policy
done_when:
  - Keep the repository ignore file intact at the repository namespace root even when its bytes match the managed template
  - Honor configured paths and prefer the modern root when modern and legacy directories coexist
  - Protect authored files through cleanup and create only the missing default scaffold on a fresh project
product_plan_contract: v1
parent: P5PCW1
parent_job: protect-safeword-guarantees.TBU1
milestone: M2
created: 2026-12-22T04:43:28.024Z
last_modified: 2026-12-22T04:44:17.912Z
---

# Keep project files safe when teams change paths

**Goal:** Test file ownership independently of content, location precedence and redirected paths.

**See:** [spec.md](./spec.md) for personas, jobs-to-be-done, and outcomes.

## Evidence and acceptance checks

All nine original path suites used customized root ignore files. That input still survives when the namespace ownership filter is removed. Only one of three suites with worked examples tested content matching the scaffold.

Run `root; put G template; full; expect G template` against clean and faulty builds. Include the existing missing-file and customized-file controls. Test redirects during cleanup, configured roots combined with redirects and both namespace directories. Check the intended destination and the absence of an unintended default write. See [faults](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/scope/run.py) and [namespace tests](../../../packages/cli/tests/reconcile-namespace-root.test.ts).

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-22T04:43:28.024Z Started: Created ticket MG5519
- 2026-12-22T04:44:17.912Z Linked findings and acceptance checks to [P5PCW1](../P5PCW1-protect-safeword-guarantees/ticket.md).
