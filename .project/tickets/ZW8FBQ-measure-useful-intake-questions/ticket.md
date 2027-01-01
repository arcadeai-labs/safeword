---
id: ZW8FBQ
slug: measure-useful-intake-questions
type: task
phase: intake
status: done
epic: "TKSQXT"
depends_on:
  - "WYEP68"
scope:
  - "Compare a well-specified request with a request that leaves one consequential choice open."
  - "Use the existing answer key and relay. Replay known decisions, accept routine approvals, and relay genuinely unresolved product choices."
done_when:
  - "The well-specified control reuses known choices and records any routine approvals."
  - "The ambiguous control asks about the consequential choice, records the answer, and applies it to the plan."
  - "The report counts questions that change scope or behavior, repeated questions, and routine approvals. It records human wait time where trace evidence supports it."
created: 2026-11-24T20:47:16.835Z
last_modified: 2026-11-24T20:47:16.835Z
---

# Measure which intake questions move the plan forward

**Goal:** Show that intake asks builders for choices that change the plan and uses answers already available.

**Why:** A low question count can hide missed decisions, while repeated routine approvals make intake expensive.

## Evidence

- [Assessment epic](../TKSQXT-evaluate-intake-and-routing/ticket.md)
- [Relevant workflow or harness code](../../../experiments/harbor/human_relay.py)

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-11-24T20:47:16.835Z Started: Created ticket ZW8FBQ
- 2026-11-24T20:47:16.836Z Planned the assessment and its completion checks.
- 2026-11-24 Both specified controls passed the hidden checks without a question. Both open controls asked about overflow. Claude asked after the first production edit and Codex asked before it. The shared policy choice is with the user. [Intake evidence](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/.project/tickets/TKSQXT-evaluate-intake-and-routing/results.md#intake-questions).
- 2026-11-24 Resumed both original sessions with the user-approved replacement rule. Both passed the hidden check that Cara joins, Ada is removed, and Ben collects before Cara. Saved and exercised the answer key against both recorded prompts. The decision reached implementation. The Product Plan milestone remained unobserved.
- 2026-12-22 Done: every done_when item is met in [results.md](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/.project/tickets/TKSQXT-evaluate-intake-and-routing/results.md); the resulting intake-handoff and handbook changes merged to main through PR #8398 on 2026-11-27. Phase left at intake because these assessment tickets never ran the feature phase sequence.
