# Freeze a paired comparison

Copy this table into the study directory, fill it in and commit it with the inputs before any scored run. Keep the answer key and other arm out of each participant's workspace.

| Record        | Fill in before collection                                                                                                                    |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Decision      | Phase, owner, promise, exclusions, wrong observable result, earliest loss and one proposed change                                            |
| Arms          | Baseline and candidate revisions, exact prompts, fixed role, evidence locations, repair and approval policy                                  |
| Cases         | Independent family IDs, development and unseen sets, starting files, dispatch packets, hashes and permitted replies                          |
| Key           | Required and forbidden outcomes, specific witnesses, equivalent proofs, severity and what counts as high impact or recurrence                |
| Execution     | Host, CLI and model versions, order, fresh sessions, parallelism, call and edit limits, timeout, retries, time and spend caps                |
| Decision rule | Per-host unit, minimum comparable pairs, thresholds, reasons for changes from the example, missing data, exclusions, stop and redesign rules |
| Evidence      | Where to save masked drafts, receipts, costs, grades, disagreements, key changes and offline replay                                          |

## Choose the comparison

- **First draft.** Vary one author instruction. Hold the brief, files, evidence placement, specialist, owner replies and repairs fixed. Save and hash the first submission before feedback. Score omissions, invented promises and unnecessary work even on approved files.
- **Reviewer.** Give both policies byte-identical copies of each defective draft and a confirmed good counterpart. Fix the repair author and instructions. Include equivalent proof elsewhere, conflicting evidence and partial repairs. Test a proposed second specialist against the same quality and workload criteria. Name the extra failures only it caught and the work it added.
- **Repair.** Vary author guidance on the same saved work and feedback. Include reversed feedback order, a suggestion conflicting with the owner's instructions, a real unresolved choice and an already adequate check. Pair arms within each condition. Score first repairs and final revisions separately.
- **Delivery.** Hold the approved revision and decision fixed. Inspect the evidence actually dispatched or replay the owner exchange. Change only the suspected handoff. A fixture can establish what the host accepts. Measure live compliance separately.

Calibrate controls before the trial. Try a known bad result and a correct alternative. Balance order within host and use isolated fresh sessions. Compare actual dispatches with the frozen packets. Log differences and withhold credit for an unverified comparison. Keep repeats of familiar cases diagnostic. Freeze new unseen product families after any tuning. A renamed example is still familiar.

## Worked reviewer protocol

[The scenario comparison](https://github.com/arcadeai-labs/safeword/issues/9806) asked whether one specialist checking all binding proof could replace the former pair. The baseline ran general review only after specialist approval. The candidate also changed specialist instructions. The comparison estimates the effect of that policy as a whole. The released workflow has one specialist and one owner decision.

1. Freeze three sets of 20 independent synthetic products in sequence. Each product has one planted defect and one intended correct control. Calibrate with the shipped specialist. Run each draft through each policy once per host. Keep the policy and scoring rules fixed across sets.
2. Use Claude Code 2.1.337 requesting `claude-opus-5-5` and Codex CLI 0.178.0 requesting `gpt-6.1-sol`. Use fresh Codex repair sessions in both arms. Six workers, 180 seconds per attempt, one retry only on timeout. Stop if all six opening jobs are unavailable.
3. Restart the full applicable review sequence on every edit. Stop on unchanged response, cycle, incomplete call or two edits plus final review. Simulate signoff only in isolated fixtures. Exhausting a budget never approves anything.
4. Grade with assignments hidden using the [scorecard](scorecard.md). At **both** checkpoints, apply all comparisons separately on **each host**. Never pool hosts to rescue a failure.

| Checkpoint                      | Minimum planted catches | Maximum wrongly returned controls |
| ------------------------------- | ----------------------: | --------------------------------: |
| First 20                        |                   19/20 |                              1/20 |
| 60 total including the first 20 |                   57/60 |                              3/60 |

Require at least as many catches and correct final approvals as baseline, no additional high-impact loss or recurring material miss, no more unjustified returns or unnecessary edits, and fewer completed reviewer calls for consolidation. For an added reviewer, freeze the minimum unique benefit and acceptable extra cost in advance. Record a reason before changing thresholds for another phase.

Stop and retain the failed result if any host fails. A redesign starts with new families. Check that the result survives disputed grades and missing pairs. After a pass, verify evidence delivery, revision identity and owner signoff on installed hosts before changing a gate. See [Harbor's scenario comparison](../scenario/README.md#compare-specialist-only-and-two-review-workflows) for current trial support.

## Worked author protocol

The [destination experiment](../../../.project/tickets/GT6JKR-bound-the-review-loop/scenario-destination/plan.md) replaced one worked example in step 5 of the 3.0.0 author guidance. It varied destination while holding content constant, then changed content for one destination. The baseline selected a middle record. Each host drafted seven settled briefs and one open owner control per arm. The same opposite-host specialist reviewed each submission. Allow one repair and full recheck, 180 seconds per author and 240 per review command, no retries.

This development screen required at least six verified pairs per host at both stages, fewer defective first drafts and a clear improvement on ignored inputs per host. Reduce preventable first returns wherever present, keep zero elsewhere and save at least one. Preserve coverage and confirmed approvals without increasing false approvals, uncertainty, wrong returns, needless examples, edits, scope or questions. A pass earns unseen validation only. A failure ends prompt tuning for this problem.
