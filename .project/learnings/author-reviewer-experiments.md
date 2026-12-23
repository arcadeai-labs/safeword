# Find where an author or reviewer loses a requirement

Covers: Safeword author and specialist reviewer experiments, scenario drafting, scope creep, review churn, evidence placement, prompt evaluation, GT6JKR.

When a draft comes back for repair, trace one agreed outcome from the owner's words
to the saved work and then to the files the reviewer actually received. Find the
first place where a correct result and a plausible wrong result look the same.
That tells you which change is worth testing.

## What the scenario studies taught us

Two archive examples both said “Archived.” Only a separate check asked whether
the messages kept their order after reload. In an offline replay, dropping the
progress ledger made 27 of 60 pairs of drafts identical to the reviewer. Moving
the extra checks into the supplied dimensions file restored all 60 distinctions.
This measured what was visible. It could not tell us what the reviewer understood.

In a [separate reviewer experiment](https://github.com/arcadeai-labs/safeword/issues/9805),
we moved the same named checks from supporting context (`dimensions.md`) into
the reviewed file (`test-definitions.md`) beside each scenario. Useful catches
rose from 5/12 to 10/12. Reviews demanding duplicate work fell from 6/18 to 0/18.
The specialist still approved one flawed draft and missed the Claude threshold.
We kept the workflow unchanged. The study left open whether proximity helped
or whether reviewers paid closer attention to the file under review.

The [first author experiment](https://github.com/arcadeai-labs/safeword/issues/9815)
tested one extra paragraph across 20 first drafts. It saved one return on Codex
and added one on Claude. Two Claude drafts used an outline heading the ledger
checker rejected. One still failed after repair and specialist approval. We kept
the released guidance. The small sample cannot establish why those errors arose.

## Choose one experiment that explains the failure

These are research options. They add no steps to normal authoring or review.

| Question | Experiment |
| --- | --- |
| Can we reproduce a past miss? | Replay the original approved inputs in a fresh session. Keep later feedback and the accepted fix hidden. Save the first submission before review. |
| Would the draft expose the wrong behavior? | Try a deliberately faulty implementation alongside a working one. A tool desk that always lends the saw can pass a saw-only example. Would choosing the drill expose it? Credit equivalent checks that exercise the same path. |
| Where did the distinction disappear? | Compare the initial examples, combined examples, saved files and dispatched copies. If the saved check vanished during handoff, investigate delivery before rewriting the author prompt. |
| Does timing matter? | Move the same sentence from initial drafting to the point where examples are combined. Keep wording and all other inputs fixed. |
| Is existing guidance interfering? | Remove one redundant instruction in an isolated trial. Check whether the original protection survives and whether the observed error falls. |
| Does the author respect scope in both directions? | Pair two otherwise identical briefs. Require order after reload in one and explicitly exclude it in the other. Score both omissions and invented obligations. Keep a genuinely undecided owner choice separate. |

## Reuse on the next ticket

For an implementation plan, the wrong result might be a migration that drops
existing records. For a failing test, it might be a test that stays green when
the bug is restored. Pick a failure the phase can actually expose.

Record the promise, a plausible wrong result, the first place the evidence was
lost, one change to test and what would make you keep the baseline. Use the
[shared evaluation ticket](https://github.com/arcadeai-labs/safeword/issues/9807)
for the paired comparison. Hold the other role fixed. Grade saved work independently
of approval, separate first drafts from repairs and report each host separately.
Count a newly discovered real blocker as useful. Track unnecessary work even
when the reviewer called it optional. Reserve unseen cases for validation.

For the original drafts, scores and replay commands, run
`git show e14bcd55c:.project/tickets/GT6JKR-bound-the-review-loop/scenario-author/results.md`
in the original research clone.
