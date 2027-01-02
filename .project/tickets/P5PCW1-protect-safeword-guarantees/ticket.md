---
id: P5PCW1
slug: protect-safeword-guarantees
type: epic
phase: intake
status: in_progress
scope:
  - Direct approval intent across chat and ticket changes
  - Project ownership, workflow recovery and cleanup under reconciliation
  - Formal methods guidance and benchmark reliability
out_of_scope:
  - Changing approval authority or cleanup policy without a decision
  - Counting injected regressions as confirmed product defects
done_when:
  - The approval replay passes on both hosts and clean controls remain valid
  - Full cleanup ownership is explicit and executable regression tests protect it
  - Retry and preview checks distinguish all documented failures
  - A fresh blinded comparison meets the adoption criteria or records a decision to retain the baseline
product_plan_contract: v1
children: ['F9J180', 'MG5519', 'JQN0WY', '7MD23M', '81QE43']
created: 2026-12-22T04:42:28.535Z
last_modified: 2026-12-24T03:38:54Z
---

# Catch hidden approval and data loss risks for Safeword users

**Goal:** Use formal methods and executable checks to protect user intent and project files during interruptions, retries and cleanup.

**See:** [spec.md](./spec.md) for personas, jobs-to-be-done, and outcomes.

## Findings and owners

| Evidence | Work item |
| --- | --- |
| Reproduced approval defect, existing task | [V3673K · Prevent unrelated replies from approving scenarios for builders](../V3673K-preserve-approval-intent/ticket.md) |
| Confirmed behavior and unresolved product decision | [F9J180 · Make full reset predictable for teams with project knowledge](../F9J180-clarify-knowledge-cleanup/ticket.md) |
| Seeded ownership and path regressions | [MG5519 · Keep project files safe when teams change paths](../MG5519-protect-project-owned-paths/ticket.md) |
| Seeded retry, preview and opt-out regressions | [JQN0WY · Preserve team edits when updates resume](../JQN0WY-preserve-edits-on-retry/ticket.md) |
| Benchmark and setup errors | [7MD23M · Give maintainers reproducible results for interrupted updates](../7MD23M-trust-coverage-results/ticket.md) |
| Skill effectiveness and future release decision | [81QE43 · Catch missing interactions for builders before reporting success](../81QE43-expose-missing-scope/ticket.md) |

The existing approval task is linked separately because this repository accepts only features as epic children. The [comparison](../../../experiments/harbor/reconcile_bench/scope/followup/README.md) uses isolated single-fault builds. It does not establish that users lost data.

The [reasoning findings](../../../experiments/harbor/reasoning-findings.md) connect the skill trials to the product risks above. Keep ordinary review as the default. Asking for a runnable assertion yielded 11 usable checks in 12 reviews across three tasks. Both guided and ordinary reviewers caught five of six unseen faults when asked for a check. Replicate on larger changes before changing defaults.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-22T04:42:28.535Z Started: Created ticket P5PCW1
- 2026-12-22T04:44:17.912Z Grouped five child features and linked the existing approval task. Recorded the open cleanup decision and adoption criteria.
- 2026-12-24T03:38:54Z Consolidated the skill evidence and open questions under 81QE43. Kept the existing guidance and the approval and cleanup decisions separate.
