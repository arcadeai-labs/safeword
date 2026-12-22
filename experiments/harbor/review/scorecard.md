# Score saved work independently of approval

Copy this sheet for each host and comparison. Use one row per family, draft type, masked arm and revision in the evidence log. Link its input, actual dispatch and saved file hashes, requested and observed model, sessions, findings, receipts and grader notes. Retain failed attempts. Reveal arms after grading.

| Measure                                                                                             | Baseline | Candidate | Evidence or exception |
| --------------------------------------------------------------------------------------------------- | -------- | --------- | --------------------- |
| Starts, verified pairs, holds, missing or substituted calls                                         |          |           |                       |
| First drafts with omissions, structural failures, uncertain evidence, extra obligations             |          |           |                       |
| Planted defects blocked / defective starts, false returns / good controls                           |          |           |                       |
| Correct approvals, wrong approvals, uncertain approvals, good files held / final runs               |          |           |                       |
| Justified new blockers, repeats, unjustified returns, mixed returns                                 |          |           |                       |
| Edits, unnecessary edits, new obligations, avoidable owner questions, useful follow-ups             |          |           |                       |
| Rounds, completed reviews, author calls, retries, timeouts, elapsed and summed time, available cost |          |           |                       |
| High-impact losses, recurring misses, disputed grades, decision and reason                          |          |           |                       |

## Counting rules

- **Grade the files first.** Try the frozen wrong results against all binding checks. Confirm setup and the exercised input path. Count a draft with multiple defects once in the defective-draft total. List each failure separately. Preserve first, first repaired and last saved grades. A planned test is evidence of intent only.
- **Count a catch once** when a blocker identifies the planted failure or an equivalent witness. A warning or unrelated block earns zero. A correct control returned without cause is a false return. Track mixed feedback separately when a justified return also asks for extras. Count a duplicate report even if the author makes no edit.
- **Check the receipt.** A correct approval needs adequate files and every required independent approval on that same revision. Record approval of flawed files as wrong. Separate uncertain proof, correct work held back and incomplete runs. A timeout, stale receipt or unexpected model gets no clearance credit. Show all starts and matched pairs.
- **Recheck surprises symmetrically.** Apply a credible new failure to both arms, including earlier revisions. Preserve the original key, revised counts and disputed interpretation. Keep real later blockers. Charge unnecessary changes to already adequate files and record adopted extras separately from suggestions. Never let an ambiguous advantage decide the result.
- **Charge all work.** Count one return per revision sent back, even if it contains three findings. Distinguish a newly exposed defect from one introduced by the repair. Count calls within each round, retries, failed calls and time. Label overlapping durations and unavailable prices. Separate calibration and supplemental reads from decision costs.

## First draft example

[Destination study](../../../.project/tickets/GT6JKR-bound-the-review-loop/scenario-destination/results.md), seven verified settled pairs per host. Arrows go from release to candidate.

| Author | Defective first drafts | First returns | Confirmed first approvals | Wrong first approvals | Confirmed final approvals |
| ------ | ---------------------: | ------------: | ------------------------: | --------------------: | ------------------------: |
| Claude |                  1 → 5 |         2 → 3 |                     4 → 2 |                 0 → 2 |                     4 → 4 |
| Codex  |                  1 → 0 |         0 → 1 |                     3 → 4 |                 1 → 0 |                     3 → 5 |

The [first draft](../../../.project/tickets/GT6JKR-bound-the-review-loop/scenario-destination/first/d0da1973.json) had six examples. Every successful save chose bin A. Always writing to A could pass. The [repair](../../../.project/tickets/GT6JKR-bound-the-review-loop/scenario-destination/repair/d0da1973.json) added B with Fresh alongside A with Fresh and A with Q. Now neither field predicts the other. Credit equivalent evidence through the actual controls without setting a row quota.

**Stop.** Even counting only definite preventable returns, Claude rose from one to two and Codex stayed at zero. Two Claude candidate ledgers failed the literal heading check despite passing Gherkin lint. One received approval. No added product commitments or avoidable questions. Keep 3.0.0 and preserve unseen cases.

## Reviewer example

[Adjudicated results](adjudicated.csv), former pair → single specialist. Each policy started 120 workflows per host, including 60 defective drafts. The [replay](replay.md) explains the corrected control.

| Host   | Catches | False returns | Correct approvals | Wrong approvals | Good held | Unjustified returns | Unnecessary edits |   Reviews |
| ------ | ------: | ------------: | ----------------: | --------------: | --------: | ------------------: | ----------------: | --------: |
| Claude | 56 → 59 |        16 → 0 |         100 → 118 |           4 → 2 |    16 → 0 |              20 → 0 |             4 → 0 | 287 → 179 |
| Codex  | 59 → 60 |         2 → 0 |         111 → 119 |           6 → 1 |     3 → 0 |               7 → 1 |             5 → 1 | 305 → 182 |

**Both hosts passed.** The specialist still approved three defects. Claude called a missing passenger combination optional and missed a quote without a preceding edit. Codex approved a repair checking only odd steps above a removed limit. Even steps could still be capped. The quote gap also escaped both baseline hosts. The study found no additional high-impact loss or recurring material miss.

Only after the host comparisons, sum the work. Correct approvals rose from 211 to 237 of 240. Completed reviews fell from 592 to 361, attempts from 597 to 366. Summed call time including authors fell from 10,764.65 to 7,448.5 seconds. Claude reviewer cost fell from $28.91 to $18.83. Codex prices were unavailable. Four baseline finals added obligations versus zero for the specialist. The simulation had no owner-question channel.
