---
id: 8FQ7MF
slug: measure-natural-workflow-routing
type: task
phase: intake
status: done
epic: "TKSQXT"
depends_on:
  - "WYEP68"
scope:
  - "Reuse the plain feature, bug, and patch fixtures. Include a resumed feature fixture and exercise a linked child if the existing controls support it."
  - "Keep the expected route and scoring rules outside the agent workspace."
done_when:
  - "The trace shows a new feature invoking or observably entering BDD before scenarios or production edits, a bug fix exercising its regression before the production edit, and a patch making a narrow edit and confirming it."
  - "A resumed feature continues at the correct phase on the existing ticket. The linked-child control uses the declared parent when that route applies."
  - "Recorded routing verdicts cite ordered trace events and retain the existing hidden correctness results."
created: 2026-11-24T20:47:16.835Z
last_modified: 2026-11-24T20:47:16.835Z
---

# Measure whether plain requests enter the right workflow

**Goal:** Show that builders get the right amount of process from ordinary requests and can resume an existing feature.

**Why:** The stock CSV run passed its hidden checks while skipping BDD intake.

## Evidence

- [Assessment epic](../TKSQXT-evaluate-intake-and-routing/ticket.md)
- [Relevant workflow or harness code](../../../experiments/harbor/workflow-routing/README.md)

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-11-24T20:47:16.835Z Started: Created ticket 8FQ7MF
- 2026-11-24T20:47:16.836Z Planned the assessment and its completion checks.
- 2026-11-24 Ran plain feature, bug, patch, and resume on both hosts. Hidden checks passed for the three fresh controls. Neither fresh feature completed BDD intake. Both hosts resumed the existing ticket, and Codex reached 23 draft scenarios. [Routing verdicts](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/.project/tickets/TKSQXT-evaluate-intake-and-routing/results.md#natural-routing).
- 2026-12-22 Done: every done_when item is met in [results.md](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/.project/tickets/TKSQXT-evaluate-intake-and-routing/results.md); the resulting intake-handoff and handbook changes merged to main through PR #8398 on 2026-11-27. Phase left at intake because these assessment tickets never ran the feature phase sequence.
