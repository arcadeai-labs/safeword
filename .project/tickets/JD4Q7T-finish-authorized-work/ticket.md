---
id: JD4Q7T
slug: finish-authorized-work
type: feature
phase: implement
status: in_progress
scope:
  - finish-work-without-reminders.NTB1.JD4Q7T.R1
  - finish-work-without-reminders.NTB1.JD4Q7T.R2
out_of_scope:
  - Fabricating original test history or consent, bypassing reviews, or
    expanding publication and merge authority.
  - New background services or cloud wakeup guarantees, automatic changes to
    external PR state, and post-merge cleanup changes.
  - Blanket exemptions, retroactive approvals, weakening test-first development
    for new work, or fixing the investigated PRs themselves.
done_when:
  - All 7 individual cases in features/finish-authorized-work.feature pass.
product_plan_contract: v1
parent: B3SEZE
parent_job: finish-work-without-reminders.NTB1
milestone: M1
created: 2026-12-15T02:36:15.656Z
last_modified: 2026-12-15T02:36:15.656Z
phase_anchors:
  - scenario-gate: features/finish-authorized-work.feature
  - plan-implementation: features/finish-authorized-work.feature
  - plan-execution: .project/tickets/JD4Q7T-finish-authorized-work/impl-plan.md
  - implement: .project/tickets/JD4Q7T-finish-authorized-work/execution-plan.md
parent_contract_digest: cbcf00b31f7cd3b84b4c1c7274552eba951e04d2e20dc4ecd7b7fc47080adb07
---

# Finish authorized work without reminders

**Goal:** Complete the applicable checks and close the ticket in an active session. Report readiness for the final revision while preserving the builder’s control over publication.

**See:** [spec.md](./spec.md) for personas, jobs-to-be-done, and outcomes.

## Work Log

- Restored the original ticket ID, scope, parent contract and [seven scenarios](../../../features/finish-authorized-work.feature) for [PR #49](https://github.com/arcadeai-labs/safeword/pull/49). The archived work log and local approvals stay in their original checkout.
- The first three [test histories](test-definitions.md) cite commits in the archive. The local task, pause, stale status and closing cases lack an established original failing run. Keep those entries open pending independent recovery under 2D15B4.
- On 0cf3ed0 the installed clients passed 37 of 42 trials. Four timed out during system sleep. One CI report described a previous wait that the scorer read as current. All five passed separately on 76482ed. The separate runs do not qualify as a complete sample.
- In all six draft trials the agent continued without a reminder, collected one implementation review and verified the closing commit. Further checks include the complete sample, reader feedback and review of the migrated change.
- On f11460f the installed clients passed 39 of 42 trials. All six draft sessions continued without a reminder and verified the closing commit. One interrupted Claude session repeated review and audit. A second reported CI as pending after it passed. Codex reported a successful check that the scorer rejected because it also described the earlier wait.
- Each client passed the separate tests-only, explicit pause and failed CI checks. On 696c87e the corrected scorer accepted the saved report and rejected seven invalid variants. This diagnostic leaves the original trial and score unchanged. The current build still needs qualification and an unfamiliar reader's feedback.
