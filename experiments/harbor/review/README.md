# Evaluate an author or reviewer change

Start with one promise and a plausible wrong result. **Where do they first look the same?** Test a change there. A shorter review loop can mean better drafts, a missing check or a reviewer approving a defect.

Use the [protocol](protocol.md) before collecting evidence and the [scorecard](scorecard.md) before revealing which version produced each result. [Replay three decisions](replay.md) without model calls. These are research tools for [#9807](https://github.com/arcadeai-labs/safeword/issues/9807). They add no steps to the shipped workflow.

## Locate the loss

Take “messages keep their order after reload.” A system that reverses them can still show “Archived.” Walk the evidence forward until that system would pass.

1. **Brief.** Did the owner require order, leave it open or exclude it? Record the accepted outcome, permitted inputs and exclusions. Keep a genuinely unresolved decision separate.
2. **Draft.** Would any example or binding check fail on reversal? Compare the first examples with the combined ones, if available. If compression dropped the only order check, try moving the same guidance to that point. Mark unobserved stages unknown.
3. **Saved files.** Read the actual revision. Credit a named test that reloads and checks the sequence. A title about order or a sort helper given already ordered input proves little. Run the real parsers for structural requirements.
4. **Dispatch.** Compare what the reviewer received with the saved evidence, including supporting files. In an [offline comparison](../../../.project/learnings/author-reviewer-experiments.md), omitting the ledger made 27 of 60 pairs identical. Restoring visibility would still leave comprehension to test.
5. **Verdict, repair and delivery.** If the reviewer saw the distinction, inspect the severity assigned. If the author changed the wrong thing, compare the repair with the blocker. If correct approvals failed to reach the owner, replay the actual exchange on the reviewed files.

For a historical miss, hide later feedback and the accepted fix. Try one change such as removing redundant guidance or relocating the same evidence. Pair a required outcome with an explicitly excluded one to detect overreach. Choose the cheapest comparison that could disprove the explanation.

Before paying for another run, [calibrate the grader](../../../.project/learnings/scenario-author-evaluation.md) by removing and restoring the decisive observation. The grade should change when the only proof disappears and recover with equivalent evidence. Adding a duplicate row should have no effect.

## Define each role's decision

Describe what this phase can establish, who decides it and what material failure would look like. Keep file syntax, matching titles and revision identity with deterministic checks. For example, a feature outline still maps to one literal `### Scenario:` ledger heading. A parser can check that. It cannot tell whether the examples distinguish two valid choices.

| Phase                   | Question to test                                          | Wrong result that might pass                         |
| ----------------------- | --------------------------------------------------------- | ---------------------------------------------------- |
| Intake                  | Does the plan preserve the owner's boundary?              | An optional export format becomes mandatory.         |
| Scenarios               | Do the checks together distinguish the promised behavior? | Saving always targets one bin.                       |
| Implementation planning | Does the design protect existing data?                    | A migration works only on empty databases.           |
| Execution planning      | Can the proposed sequence expose the risk?                | A destructive step precedes the only recovery check. |
| Implementation and test | Would the saved test fail on the original bug?            | A helper hides a second call to the real scanner.    |
| Verification and audit  | Does the evidence cover the claimed revision and surface? | A passing fixture is credited as a live host trial.  |

For the **reviewer**, ask for a permitted situation, the observable wrong result and why every applicable check together could still pass. Credit equivalent proof. A suggested fix is optional unless the method itself is required. Group duplicate findings by the same failure, retain independent failures and let warnings and backlog items stand without blocking.

For the **author**, check each blocker against the agreement. Repair justified gaps together, preserve working checks, decline new obligations and escalate only material unresolved choices. Inspect what changed. After an edit, rerun every applicable independent review on the complete relevant revision. A different real failure found then is useful. A demand to repeat adequate proof wastes a round.

## Test a repair for scope creep

A scanner skipped the second table. Review also suggested at most one classification per line. Repeat the same feedback with the limit open and with the owner requiring it. Run the **saved tests** against each variant on both the first repair and final files. The table gives the expected results to freeze before the trial.

| Scanner substituted                                                                   | Limit open | Limit required |
| ------------------------------------------------------------------------------------- | ---------- | -------------- |
| Restore the skipped table bug                                                         | Reject     | Reject         |
| Keep both findings, undo only the speedup, 12 calls on six lines                      | Accept     | Reject         |
| Keep both findings, two calls on different lines                                      | Accept     | Accept         |
| Repeat a line through a direct call outside the helper, still at most six calls total | Accept     | Reject         |

Observe the real classifier by line independently. A helper counter can miss a bypass. An exact total of six would reject the faster valid scanner. A useful optimization can stay when performance is open. Count a new obligation if the tests require it. Report broken setup separately from a test that runs and rejects a valid result.

In the [repair study](https://github.com/arcadeai-labs/safeword/issues/9807#how-to-test-a-repair-for-scope-creep), all eight approved suites with the limit required missed the direct call. The scope benefit repeated only on Claude. Keep the released guidance. The original general review trials remain in the research clone.
