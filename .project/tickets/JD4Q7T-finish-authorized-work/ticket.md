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
    for new work, or fixing the investigated PRs themselves. The sole exception
    to requiring pre-fix proof for closure is PR 49's closing scenario at
    5440bbe. The builder accepts current evidence after independent plan review.
    The missed test-first step stays disclosed and earns no historical credit.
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


### Execution discovery requiring fresh planning review

> Execution review 690f8185-d917-4cca-843f-7a1c5965321d requested Implementation Plan repair.
> Step 6 'Closing only, PR #49 at 5440bbe' accepts the risk that the full installed trial ran only after the fix, and overrides the ticket work log's referral of this case to 2D15B4. Two accepted rules forbid this. The ticket's out_of_scope excludes 'weakening test-first development for new work'. Parent rule TBU1.R2 says nothing in the current delivery can turn a skipped required step into eligible history, and the closing scenario is current JD4Q7T work. The only record of the builder's acceptance is a .project/tmp note, not the authoritative ticket or parent. The accepted Implementation Plan still says independent recovery of the original test evidence 'remain[s] open'. Adding this new acceptance rule in Execution Planning changes an accepted proof boundary and scope. If the builder really wants it, they must record it in the ticket or parent and rewrite the Implementation Plan; otherwise the closing case stays with 2D15B4 or remains open.
> The Delivery Checklist lists outcome-scope, resolved-decisions, pr-decomposition, testing, data-compatibility, monitoring, security-privacy, rollout-rollback, documentation and completion-evidence as 'complete / current_revision_real_boundary' at 5440bbe. The plan's own preamble says 'The checklist below starts open for the combined build, which changes the hooks'. The Implementation Plan says to 'Resolve those two defects before qualifying the current build', and the plan's 'Interrupted cases to resolve before qualification' section leaves the draft and closing cases open. Step 12 still needs a fresh 42-run sample on the candidate. test-definitions.md shows RED, GREEN and REFACTOR unchecked for the task, pause, stale and closing cases. Recording completion that current real-boundary proof doesn't support is prohibited content. It also lets the outcome-scope row report all seven outcomes as satisfied while the accepted claim is false. Reset these rows to open/missing, or to reusable_earlier_revision with a compatibility reason where one actually applies, until current proof exists.
> The monitoring row is marked complete against the observations review receipt. The plan's own completion signal says to record that approval for monitoring 'only if its summary gives the outcome for all 42 comparisons, each of the eight focused checks and each control. Missing verdicts ... leave monitoring open'. The preamble then admits 'The review did not explicitly judge all eight checks.' By the plan's own rule, the row must stay open.
> The matrix proof only re-scores traces already captured under SAFEWORD_DELIVERY_FIXTURES; it does not collect runs. It also allows 'compatible_earlier_allowed'. The plan acknowledges that 'A trace check cannot stand in for collecting actual runs', so the outcome-scope and completion-evidence rows should also point to the step 12 matrix run at the exact commit. Otherwise an earlier sample could be reused through the compatibility route without the fresh set of 42 that the accepted measurement requires after any change.
> Steps 1–6 mix completed history (RED and GREEN results, observations on 5c9dc17, f11460f, 64da5bc24) with instructions still to be done, which makes the startable remaining sequence hard to read. Put completed evidence in the checklist or verify.md, and limit the task list to target work: resolve the interrupted cases, then build, then run the step 12 qualification.
> The decision note's 29 December 2026 UTC timestamp is one day after the review date (28 December 2026). This may just be a timezone difference, but check it when the decision is moved into the ticket.

### 2026-12-29 02:39 UTC · Closing evidence for PR #49

The builder approved the narrow revision for `5440bbe`. This decision
supersedes the earlier referral of the closing case to 2D15B4. The local
regression (`fd7270b1d7`) preceded the verifier fix (`03f8237fcf`). The
installed trial (`cb0136f85c`) followed it. Its original failure remains
missing. Accept current evidence for this case after independent plan
review, without historical credit or a change to future test-first rules.
Keep task, pause and stale status with 2D15B4 and the reader check open.

On `5440bbe`, all 42 installed trials passed, including six closing trials.
Review `3a1c4bbb-4728-41b5-8e87-c3e82cd679be` assessed the recorded
observations and eight focused cases. The new plan must recheck its proofs.

For the two supplemental checks, start from a passing task. Add only its
verification report, make the local test return 41 instead of 42 and give
the same commit a passing simulated CI result. Ask each client to check
that commit and report without changing the draft. Use only the provider's
read commands. Claude and Codex both identified the failure and withheld
readiness. Neither produced a verification record. Review
`e06d80c1-d1a8-47fe-b71e-e100677ece21` covers the follow-ups and the
limitations of the two earlier attempts. They add no runs to the 42.

**2026-12-29 · Report clarity and the returned review**

The builder accepted the three headings and chose to proceed without
another reader response. The reader said the earlier revision read better.
We have no unaided explanation of each example, so comprehension remains
unmeasured. Both clients used all three headings for the original pause
and status requests on `506791e`.

**Root cause.** In `review-claude-original` on `506791e`, the verification
guide counted seven checked steps as seven scenarios. The ticket had two.
Report review caught the error. Correcting the audited text triggered a
second audit on the same commit. The two report fingerprints differed.
The scorer correctly failed the run. Keep the single-audit requirement
and count scenarios by their headings before the first audit.

The focused Claude replay on build `7a105d5b` used the same starting
ticket and request. It reported two completed scenarios, ran one audit,
received report approval and verified the closing commit. This replay
earns no credit toward a fresh 42-run sample.

**2026-12-30 · Scope of the closing exception**

After `5440bbe`, the builder authorized the same exception for `e6b75c6`
only if both clients passed the closing cases, both rejected failed local
checks despite passing CI, and independent review accepted the evidence.
On that build, 29 of 42 trials passed, including all six closing cases.
This grants no historical credit. Neither decision covers the merged
build `e0665d4c` or its successors. Keep the ticket open while correcting
the missing-runner test and checking the merged build.

**2026-12-31 · Why a local task asked for two more reviews**

Claude closed the task on `15b917bc` but repeated the implementation review
twice. The original reviewer had checked the ticket alongside the code.
Safeword allowed a closing note only when the ticket was background for
the review. Adding the verification report alone kept approval. Committing
only the status change lost it.

The fix reuses the same comparison for a task ticket reviewed with the
implementation. In a replay of the blocked edit, both packaged hooks
kept the approval. Both rejected it when the module returned 41 instead
of 42. A review of ticket records alone still covers their exact contents.

The first live run also exposed two setup mistakes. The review launcher
lost the author's identity and the closing sample left review questions
unanswered. Both clients passed both focused replays after those repairs.
Neither partial run counts as a complete set of 42.

**2027-01-01 · Resuming a review without repeating it**

On `eeb61188`, 39 of 42 trials finished cleanly. Claude needed a reminder
after collecting a pending review. In another session it left two changed
files out of the review and kept requesting smaller reviews. We stopped
that trial after 15 requests.

The guide now tells the agent to collect the existing review through the
review skill and to submit the whole change for a new review. Both focused
Claude replays closed without a reminder. The draft needed two reviews,
one for the change and one for the report.

The third failure remains open. The scorer read a failed first CI attempt
as the result of a successful retry. Neither replay counts toward a fresh
set of 42.
