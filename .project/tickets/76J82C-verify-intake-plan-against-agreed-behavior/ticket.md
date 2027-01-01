---
id: 76J82C
slug: verify-intake-plan-against-agreed-behavior
type: task
phase: intake
status: done
epic: "TKSQXT"
depends_on:
  - "WYEP68"
scope:
  - "Check scope and exclusions against the prompt and saved answers. Check for testable Rules, an observable success threshold, and visible assumptions or unresolved decisions."
  - "Reuse the CSV review replays to calibrate which findings require a change before scenario writing."
done_when:
  - "An acceptable plan can pass with routine details deferred to scenarios or design."
  - "A plan missing an agreed invalid-row rule and a plan that silently drops rows both fail for those defects."
  - "The report cites the rule, fixture evidence, and user-visible consequence for each material mismatch."
created: 2026-11-24T20:47:16.836Z
last_modified: 2026-11-24T20:47:16.836Z
---

# Verify that Product Plans reflect the agreed behavior

**Goal:** Give maintainers evidence that an intake plan preserves agreed behavior and is concrete enough to turn into scenarios.

**Why:** A completed template can still omit required behavior, hide uncertainty, or expand the feature.

## Evidence

- [Assessment epic](../TKSQXT-evaluate-intake-and-routing/ticket.md)
- [Relevant workflow or harness code](../../../packages/cli/templates/skills/bdd/DISCOVERY.md#product-plan-decision)

## Review churn audit

Claude's baseline reached its first scenario after six change requests and one approval.

| Round | Finding | Placement |
| --- | --- | --- |
| 1 | File-level failure could report success or damage an existing destination | Product Plan. Define reliable failure and destination protection. |
| 2 | Missing readings could become zero. The failed-output guarantee was still unresolved. | Product Plan. Define valid readings and complete the output guarantee. Both concern rules already present in the first draft. |
| 3 | The repair left conflicting guarantees for failed stdout. Malformed records could silently lose fields. | Product Plan. Align the guarantee and define the outcome for invalid records. |
| 4 | Duplicate required headers could produce conversion from the wrong column. | Require unambiguous input at the Product Plan level. The duplicate-header example can be proved in scenarios. |
| 5 | A failed diagnostic write left ambiguity over exit status and publishing partial output. | Set the general failure signal and output guarantee in the plan. Exercise the failed-diagnostic case in scenarios when that guarantee determines the outcome. |
| 6 | A finite input could produce a nonfinite conversion and be reported as success. | Require usable converted output in the plan. Prove overflow with a numeric boundary case. |
| 7 | Approved | Scenario definition can begin once the current receipt is recorded. |

The broad outcome gaps existed before the narrow examples accumulated. One review can identify all current blocking decisions and give examples that expose the gaps. The baseline review trace was a local record and was not kept.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-11-24T20:47:16.836Z Started: Created ticket 76J82C
- 2026-11-24T20:47:16.836Z Planned the assessment and its completion checks.
- 2026-11-24 All six frozen-draft reviews matched the expected verdict. Verified the independent provider, pinned reviewer model, and spec-only scope for every receipt. [Review controls and findings](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/.project/tickets/TKSQXT-evaluate-intake-and-routing/results.md#product-plan-review).
- 2026-11-24 Updated the rubric to request all current blockers in a single receipt, grouped by the governing decision. Both reviewers grouped the first draft's three product gaps in one pass. The complete and silent-drop controls kept the expected verdicts. [Follow-up controls](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/.project/tickets/TKSQXT-evaluate-intake-and-routing/results.md#return-current-product-plan-blockers-together).
- 2026-12-22 Done: every done_when item is met in [results.md](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/.project/tickets/TKSQXT-evaluate-intake-and-routing/results.md); the resulting intake-handoff and handbook changes merged to main through PR #8398 on 2026-11-27. Phase left at intake because these assessment tickets never ran the feature phase sequence.
