# Product Plan for Safeword intake assessment

<!-- safeword:product-plan-contract:v1 -->

## Product Bet

- **Problem / Why now:** The stock CSV trial passed the hidden checks while skipping intake. The matched trial entered intake and reached its budget cap before scenarios. Report both outcomes when evaluating workflow changes.
- **Expected outcome:** Maintainers can identify where a trial diverged and show that a plain feature reaches scenarios with its accepted behavior intact.
- **Persona outcome inventory:**
  - **Safeword Maintainer:** Sees whether setup, routing, questions, the plan, and the handoff worked. A failed check has trace evidence and an attributable cause. An unobservable result remains visible so the maintainer can rerun it with the missing evidence.
- **Known facts:** The focused Product Plan replay approved a late CSV draft under the narrower rubric and still rejected a rule that silently dropped rows. The stock CSV run passed its three hidden checks while recording zero Safeword phases.
- **Assumptions:** The existing Harbor fixtures and trace records can cover most checks. A resumed-ticket fixture or a missing-evidence control may need a small addition.
- **Unresolved product decisions:** None for defining these assessments.
- **Success threshold:** A plain feature starts the right workflow, preserves agreed behavior through intake, earns its applicable current review, and writes a Rule-linked scenario before a production edit. Bug and patch controls follow their intended routes. Reports retain the hidden correctness result.
- **Project non-goals:** Redesigning phases or expanding this assessment beyond the first scenario.
- **Reversibility:** Two-way.

## Jobs To Be Done

### evaluate-intake-and-routing.SWM1 — Identify the cause of an intake failure

**Persona:** Safeword Maintainer (`SWM`)

> When I change intake guidance, I want trace-backed evidence of what happened before and during intake, so I can tell whether the change helps builders reach scenarios.

#### evaluate-intake-and-routing.SWM1.R1 — Setup and routing can be verified from the trial evidence

The report identifies the workspace and runtime, cites the agent actions that establish its route, and preserves evidence of setup failures.

#### evaluate-intake-and-routing.SWM1.R2 — The intake evidence supports the first scenario

The report shows how material decisions reached the agreed Rules, whether the plan was reviewed where required, and whether the first scenario proves a Rule.

## Shape

### M1 — Establish a trustworthy control

- **Outcome:** Reproducible setup evidence and plain-prompt routing verdicts.
- **Non-goals:** New routing enforcement.

### M2 — Verify intake decisions and handoff

- **Outcome:** Evidence of useful questions, an accurate plan, and a Rule-linked scenario on the expected ticket.
- **Non-goals:** Changing downstream planning or delivery criteria.

## Killer Demo

> A maintainer runs the plain CSV request in Harbor and can point to the exact route, decisions, current approval, and first scenario in the report, with time and spend through that scenario.

## Surfaces

Affected:

- Harbor trial reports and workflow scoring.
- Claude Code and Codex trace evidence where the chosen fixture supports them.
