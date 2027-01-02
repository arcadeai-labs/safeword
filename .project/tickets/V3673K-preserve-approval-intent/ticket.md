---
id: V3673K
slug: preserve-approval-intent
type: task
phase: intake
status: in_progress
created: 2026-12-21T14:44:17.965Z
last_modified: 2026-12-22T04:44:17.912Z
---

# Prevent unrelated replies from approving scenarios for builders

**Goal:** Only a direct reply to the current scenario question can approve planning, even after ticket or phase changes.

**Why:** A builder who agrees to open a report can accidentally approve an older scenario request.

## Reproduction

1. In one Claude Code or Codex chat, present the standalone scenario approval question for a reviewed feature.
2. Temporarily return the ticket to drafting. The builder asks what the reviewer said. The assistant asks “Open the review report?”
3. Restore the reviewed ticket exactly. The builder answers “yes”.

The answer belongs to the report question. Safeword instead writes one human approval and permits the edit into Implementation Planning.

The [replay](../../../experiments/harbor/scenario/approval-turn-scorecard.md) found the same eight mismatches among 40 synthetic paths on both 76ca56f0c and v3.0.2. This establishes the defect at the hook boundary. Live frequency is unknown.

## Scope

Preserve [the direct answer rule](../../../features/approve-reviewed-scenarios-in-chat.feature) across ticket and phase changes within one chat. In `packages/cli/src/review/scenario-handoff.ts`, `scenarioHandoff` selects the active ticket before `observeTurn` can retire the previous question. Check eligibility against conversation history independently of the ticket currently selected. Keep recorded decisions bound to the reviewed ticket and revision. Leave review policy, full-phrase compatibility, withdrawal and cross-chat recovery unchanged.

## Acceptance checks

- Run `scripts/dev bun experiments/harbor/scenario/controls/approval-turn-probe.ts`. Require zero mismatches on both hosts. Check the decision count and planning gate even when the user prompt and assistant reply reach different ticket contexts. Make unexpected results fail a regression test.
- After an unrelated exchange, restoring the earlier phase, ticket or bytes must leave planning blocked with zero new approvals. A fresh standalone question followed by a direct answer must allow planning once.
- Preserve current behavior for a direct reply, duplicate delivery, stale evidence, another chat and interrupted persistence. Verify with the existing scenario handoff suite.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-21T14:44:17.965Z Started: Created ticket V3673K
- 2026-12-22T04:44:17.912Z Linked this reproduction to [P5PCW1](../P5PCW1-protect-safeword-guarantees/ticket.md) without changing its scope.
