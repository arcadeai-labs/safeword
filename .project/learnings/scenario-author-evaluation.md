# Measure whether scenario drafts rule out the wrong behavior

Covers: scenario author evaluation, first review churn, false approvals, evidence placement, isolated fixtures, GT6JKR.

This is a worked example for [the evaluation guide (#9807)](https://github.com/arcadeai-labs/safeword/issues/9807). It belongs in research. It adds no steps to writing or reviewing a scenario.

## Follow one agreed outcome

The operator chooses a bin and a label. Could a program that always writes to A pass? Read the brief, then **all successful examples together**, then the named checks in the saved files, then the specialist's actual input. Stop at the first place where the right and wrong programs produce identical observations.

- **Drafting.** [Six examples](../tickets/GT6JKR-bound-the-review-loop/scenario-destination/first/d0da1973.json) still permit writing to A every time. Varying invalid inputs proves rejection. It tells us little about successful writes. The [repair](../tickets/GT6JKR-bound-the-review-loop/scenario-destination/repair/d0da1973.json) adds B with Fresh to A with Q and A with Fresh. That also rules out deriving each input from the other. Row count alone misses the distinction.
- **Evidence placement.** A named check through the real selection controls can suffice. In the [loan repair](../tickets/GT6JKR-bound-the-review-loop/scenario-destination/repair/8fa78850.json), only the dimensions changed. A service test receiving an already correct ID cannot establish what the screen sends. If its path is unclear, preserve that uncertainty. Requiring identical proof on screen can waste a round.
- **Handoff.** In the [historical replay](../tickets/GT6JKR-bound-the-review-loop/scenario-author/visibility.txt), keeping the ledger distinguished 60/60 pairs. Removing its contribution left 33/60. Moving those checks to dimensions restored 60/60. Compare the actual packet before blaming the author. Visibility alone says nothing about comprehension.
- **Decision.** The [specialist spotted a fixed bin](../tickets/GT6JKR-bound-the-review-loop/scenario-success/review-first/8ea4bb20.json) and approved with a warning. The problem survived the handoff. Count a miss when the counterexample survives an approval, even when the reviewer mentions it.

## Calibrate on saved work before buying another trial

1. Freeze a wrong behavior, a correctly distinguished example and a nearby excluded obligation. For example, require preserved order only where agreed. The [archive comparison](../tickets/GT6JKR-bound-the-review-loop/scenario-simple/results.md) also shows how requiring a status after reopening can quietly expand scope.
2. Remove and restore just the decisive observation. The [offline controls](../tickets/GT6JKR-bound-the-review-loop/scenario-calibration/controls.py) do this for a current-team check through the real report action. A useful grader changes its answer and accepts equivalent evidence. A grader that rewards more examples can prefer a weaker draft.
3. Record study, case family, author, arm, revision and artifact hash. Grade files and behavior independently of the verdict. Keep a concrete counterexample, an unclear assumption and a demonstrated catch distinct. Recheck approved work with the same faults. Include literal ledger titles and relevant doctor messages. The fixture's overall exit code includes unrelated setup issues.
4. Join the observed reviewer, model, targets, status and input hashes. Pair within a case and author. Retain substitutions, timeouts and holds in workload. Count one return per draft and track each reason across repairs. Distinguish a repeated demand, a newly discovered defect and an error introduced by the repair.
5. Report planned scope alongside extra obligations, edits, questions, examples, calls, time and available charges. Keep controls apart from settled work. Freeze a decision rule before collection. Reserve independent validation for candidates that earn it.

The [decision report](../tickets/GT6JKR-bound-the-review-loop/scenario-decision/results.md) links the eight screens and their original grading rules. Its [scorecard](../tickets/GT6JKR-bound-the-review-loop/scenario-decision/scorecard.csv) and [return judgments](../tickets/GT6JKR-bound-the-review-loop/scenario-decision/returns.csv) show the difference between a round of work and a reason for that round.
