---
id: WYEP68
slug: verify-harbor-setup-before-scoring
type: task
phase: intake
status: done
epic: "TKSQXT"
scope:
  - "Reuse the comparison snapshot and runtime receipt to verify the fixture, workspace root, bundle identity, CLI, and model settings."
  - "Prove the intended skill and phase guide are accessible to the trial, and check reviewer access on cases that require independent review."
done_when:
  - "A clean control reports the fixture revision, runtime hash, model IDs, and presence of the required tools before scoring."
  - "A wrong-root control and a broken-plugin or denied-reference control both report a specific setup failure before any routing verdict is assigned."
created: 2026-11-24T20:47:16.834Z
last_modified: 2026-11-24T20:47:16.834Z
---

# Verify Harbor setup before scoring Safeword

**Goal:** Give maintainers evidence that an eval starts in the intended workspace with the chosen Safeword runtime and working review tools.

**Why:** A broken plugin archive, denied reference read, or unavailable reviewer can make a healthy workflow look broken.

## Evidence

- [Assessment epic](../TKSQXT-evaluate-intake-and-routing/ticket.md)
- [Relevant workflow or harness code](../../../experiments/harbor/comparison_agent.py)

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-11-24T20:47:16.834Z Started: Created ticket WYEP68
- 2026-11-24T20:47:16.836Z Planned the assessment and its completion checks.
- 2026-11-24 Both native hosts opened the installed BDD skill and its intake guide in Harbor. The four negative controls reported specific setup failures before author launch. [Controls and runtime identity](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/.project/tickets/TKSQXT-evaluate-intake-and-routing/results.md#setup).
- 2026-12-22 Done: every done_when item is met in [results.md](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/.project/tickets/TKSQXT-evaluate-intake-and-routing/results.md); the resulting intake-handoff and handbook changes merged to main through PR #8398 on 2026-11-27. Phase left at intake because these assessment tickets never ran the feature phase sequence.
