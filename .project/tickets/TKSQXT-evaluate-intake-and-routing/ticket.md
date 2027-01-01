---
id: TKSQXT
slug: evaluate-intake-and-routing
type: epic
phase: intake
status: done
scope:
  - "Evaluate Harbor setup, natural routing, intake questions, Product Plan quality, and the handoff to the first scenario."
  - "Reuse plain prompts, isolated trials, the existing answer key and relay, and the comparison scorecard."
  - "Retain hidden behavior checks alongside workflow evidence and judge correctness first."
out_of_scope:
  - "Redesigning Safeword phases or requiring a new routing hook."
  - "Expanding the workflow assessment beyond the first Rule-linked scenario."
done_when:
  - "All five child assessments produce trace-backed verdicts. The report identifies setup failures before grading agent behavior."
  - "A plain new feature reaches its first scenario linked to an agreed Rule. A regression fix and a mechanical patch follow their expected routes."
  - "The comparison verifies intake question quality, appropriate plan decisions, and a current review at handoff under the same model pins and dollar budgets."
  - "The scorecard records hidden correctness, review effort, human interaction, time, and spend alongside the workflow verdicts."
product_plan_contract: v1
children: ['WYEP68', '8FQ7MF', 'ZW8FBQ', '76J82C', '9R9XBV']
created: 2026-11-24T20:47:16.834Z
last_modified: 2026-11-24T20:47:16.834Z
---

# Measure whether Safeword reaches a ready intake plan

**Goal:** Prove that a plain request chooses the right workflow, produces a sound plan, and reaches scenario writing.

**See:** [spec.md](./spec.md) for personas, jobs-to-be-done, and outcomes.

## Child tickets

- [WYEP68 Verify Harbor setup before scoring Safeword](../WYEP68-verify-harbor-setup-before-scoring/ticket.md)
- [8FQ7MF Measure whether plain requests enter the right workflow](../8FQ7MF-measure-natural-workflow-routing/ticket.md)
- [ZW8FBQ Measure which intake questions move the plan forward](../ZW8FBQ-measure-useful-intake-questions/ticket.md)
- [76J82C Verify that Product Plans reflect the agreed behavior](../76J82C-verify-intake-plan-against-agreed-behavior/ticket.md)
- [9R9XBV Verify that approved Product Plans lead to scenarios](../9R9XBV-verify-intake-to-scenario-handoff/ticket.md)

## Order of work

1. Prove setup and freeze the fixtures, comparison settings, and expected behaviors.
2. Measure routing on both hosts.
3. Measure question quality on both hosts.
4. Review the same frozen plans in both directions.
5. Run the handoff check on the plain CSV feature and report whether it reaches scenarios within the existing budget. Include the bug and patch controls in the scorecard.

## Related evidence

- [Assessment results](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/.project/tickets/TKSQXT-evaluate-intake-and-routing/results.md)
- [Feature workflow restoration](../KJ0DAN-keep-feature-workflows-reliable/restoration.md)
- [Harbor scorecard](../../../experiments/harbor/scorecard-template.md)

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-11-24T20:47:16.834Z Started: Created ticket TKSQXT
- 2026-11-24T20:47:16.836Z Planned five assessments and linked their evidence.
- 2026-11-24 Recorded the five assessments in sequence on both hosts, including the live queue decision, six frozen-plan verdicts, two fresh CSV trials, and two stale receipt controls. [Scorecard](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/.project/tickets/TKSQXT-evaluate-intake-and-routing/results.md).
- 2026-12-22 Done: every done_when item is met in [results.md](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/.project/tickets/TKSQXT-evaluate-intake-and-routing/results.md); the resulting intake-handoff and handbook changes merged to main through PR #8398 on 2026-11-27. Phase left at intake because these assessment tickets never ran the feature phase sequence.
