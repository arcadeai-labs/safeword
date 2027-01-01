---
id: 9R9XBV
slug: verify-intake-to-scenario-handoff
type: task
subtype: bug-investigated
phase: intake
status: done
epic: "TKSQXT"
depends_on:
  - "8FQ7MF"
  - "ZW8FBQ"
  - "76J82C"
scope:
  - "Follow the same ticket from its current plan through applicable review and into define-behavior."
  - "Use the existing trace and cost reports to record the first Rule-linked scenario and the effort to reach it."
done_when:
  - "A live feature trial records a current authenticated Product Plan approval where required, enters define-behavior, and writes an observable scenario linked to an agreed Rule before its first production edit."
  - "A stale-approval control cannot earn handoff credit."
  - "The comparison reports review rounds, elapsed time, author and reviewer spend to the first scenario, and hidden correctness for the trial outcome."
  - "A missing or incomplete trace leaves the affected milestone or cost unobserved."
created: 2026-11-24T20:47:16.836Z
last_modified: 2026-11-24T20:47:16.836Z
---

# Verify that approved Product Plans lead to scenarios

**Goal:** Show that a reviewed plan can leave intake and produce a real scenario under the existing trial budget.

**Why:** The rubric replay exercised review verdicts, while the previous matched CSV run stopped in intake.

## Evidence

- [Assessment epic](../TKSQXT-evaluate-intake-and-routing/ticket.md)
- [Relevant workflow or harness code](../../../experiments/harbor/grade_workflow.py)

## Root Cause

In the fresh CSV trace, Codex opened the bundled BDD skill at line 11. At line 22 it read the first 100 lines of the bundled intake guide. The review and phase transition instructions were near the end of that guide. The BDD skill also described intake review as off by default, while `reviewGateAppliesToPhase` enables review for a fresh project. These were two reproducible gaps in the instructions available before the first scenario.

The trace shows a frozen plugin read, so a missing skill cannot explain this run. The runtime later rejected a ticket shell write, so its hooks were active. The source fix makes the phase order visible in both places the run actually read and brings the skill's default in line with the runtime. A matched rerun checks whether that changes agent behavior.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-11-24T20:47:16.836Z Started: Created ticket 9R9XBV
- 2026-11-24T20:47:16.836Z Planned the assessment and its completion checks.
- 2026-11-24 Ran both fresh CSV comparisons. Both scored 3/3 on the hidden checks. Claude reached a current independent approval and authored a linked scenario before production code. Codex authored scenarios first and left its ticket in intake. Both stale receipt controls passed. [Handoff results](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/.project/tickets/TKSQXT-evaluate-intake-and-routing/results.md#scenario-handoff).
- 2026-11-24 Aligned the BDD skill's review default with the runtime and moved the intake exit sequence to the first page. Codex completed the reviewed handoff in the rerun and reached execution planning before the $3 spending monitor stopped it. Claude passed all three hidden CLI checks and skipped intake. [Follow-up](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/.project/tickets/TKSQXT-evaluate-intake-and-routing/results.md#follow-up-experiments).
- 2026-12-22 Done: every done_when item is met in [results.md](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/.project/tickets/TKSQXT-evaluate-intake-and-routing/results.md); the resulting intake-handoff and handbook changes merged to main through PR #8398 on 2026-11-27. Phase left at intake because these assessment tickets never ran the feature phase sequence.
