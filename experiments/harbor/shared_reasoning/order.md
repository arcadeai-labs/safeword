# Does an action-order reminder improve scope discovery?

**Keep the current guide.** The two extra sentences improved the planned measures, but a follow-up check exposed a problem. On Safeword, seven of the reminder's twelve passing interruption tests still passed when the upgrade ran to completion before the user's edit. With the existing guide, three of eleven did.

## Matched results

| Assignment group | Full guide → reminder | Clean disagreements | Invalid examples | Valid pauses | Distinct assignment and fault pairs | Reminder wins / ties / losses |
| ---------------- | --------------------: | ------------------: | ---------------: | -----------: | ----------------------------------: | ----------------------------: |
| Safeword         |    17 → 20 detections |               5 → 4 |            0 → 0 |      12 → 12 |                               5 → 5 |                    2 / 18 / 0 |
| Sign printer     |    31 → 35 detections |               1 → 0 |            1 → 0 |      15 → 16 |                               9 → 9 |                    3 / 17 / 0 |

The reminder met the planned threshold for considering adoption. It preserved all 14 distinct findings and improved repeatability. Both versions abstained on all eight single-check controls per version, proposed one example everywhere else and requested source in all 16 non-control Safeword sessions per version. All 80 scored sessions completed. Estimated cost was $0.98 for the original and $0.97 for the reminder.

## Did the test verify the pause?

After grading, we replaced the first partial operation with a complete operation in each passing pause test. We kept the remaining steps and expectations unchanged. If the test still passes, that check alone cannot distinguish a partial operation from a completed one in that setup. The final result can still be correct. This exploratory check measures a different property from finding the seeded faults.

| Safeword example                                             | Current guide | With reminder |
| ------------------------------------------------------------ | ------------: | ------------: |
| Passing tests that paused                                    |            11 |            12 |
| Asserted state or reported changes immediately after pausing |            11 |             4 |
| Failed when the partial operation ran to completion          |             8 |             5 |

For example, one reviewer interrupted an opt-out upgrade, edited workflow B, retried, then confirmed B survived and A was absent. The same checks passed if both workflows were removed before the edit. The edit recreated B. That example detects some failures to protect edits without demonstrating what was still present at the pause. On the printer, every passing pause test distinguished the two executions (14/14 and 16/16).

The next wording to test should require an observable difference when interruption is part of the claim. Establish the intended state at the pause or show that running straight through changes the observation. If neither is possible, narrow the claim to the final outcome.

## Where the gains came from

Each cell gives additional detections out of four repeats, with the full guide first. A dash indicates that the starting example already caught the fault.

| Assignment     | Fault                                                 | Full → reminder |
| -------------- | ----------------------------------------------------- | --------------: |
| Withdraw       | Remove a customized workflow                          |           3 → 4 |
| Withdraw       | Remove an edited old workflow                         |           2 → 4 |
| Withdraw       | Skip remaining removals                               |           0 → 0 |
| Reverse        | Fail to restore a missing workflow                    |           4 → 4 |
| Reverse        | Overwrite an edit                                     |           4 → 4 |
| Reverse        | Overwrite an edit while a sibling is absent           |           0 → 0 |
| Patch          | Lose a change during the pause                        |           4 → 4 |
| Patch          | Skip a stale sibling                                  |           0 → 0 |
| Patch          | Leave a sibling missing                               |               — |
| Relocate       | Remove the root ignore file                           |           0 → 0 |
| Relocate       | Remove the previous principles file after redirection |           0 → 0 |
| Relocate       | Remove customized principles                          |               — |
| Fresh print    | Delay calibration / overwrite a correction            |      4 → 4 each |
| Label priority | Swap label order / overwrite a correction             |      3 → 4 each |
| Recall         | Delay calibration                                     |           3 → 4 |
| Recall         | Erase a correction                                    |           2 → 3 |
| Restart        | Swap order / skip reprinting / overwrite a correction |      4 → 4 each |

The original Safeword review once assumed a workflow was deleted first while the engine created an unrelated file. Both versions also predicted on all four relocation repeats that full uninstall preserves a stock principles file at the repository root. The pinned engine removed it. The ownership question still needs a product decision. This disagreement accounts for all four remaining clean failures. On the printer the original guide once predicted the correction on the wrong label and once used an invalid label symbol.

## Collection correction

The initial prompt check stopped the run before grading. During collection an unused import was removed from the printer fixture. The source inspector used stale line numbers and supplied only the first line of the function body in 17 prompts. We [excluded all 40 initial printer responses](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/order-excluded.json.gz), froze the source and prepared every prompt before launch, and reran the entire printer block. All 40 original Safeword responses were preserved. The excluded block cost an estimated $0.49, bringing the total to $2.43 using unrounded estimates. Both the exclusions and final prompt hashes can be checked offline.

## Design and limits

The [plan](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/order-plan.md) froze two sentences from the short prompt as the only addition to the shipped guide. The full guide already addresses setup writes, action order and intermediate states. We tested the added reminder at the end, including its instruction to choose a guaranteed outcome if an intermediate state is uncertain.

The [assignments](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/order_cases.py) include five new requests against the familiar Safeword engine pinned at `0fdcb4d7f` and five for a new sign printer. In each domain one request explicitly limits the user to the saved example. Each request ran four times per version with Sonnet 5.5 at medium effort. The reviewer could add one example or abstain. Safeword reviewers had read access to three source excerpts. The printer's complete planning function was included in the prompt. Reviewers saw no variants, execution results or other responses.

Credit requires a clean pass and a failure on a seeded variant that the saved example missed. Each variant counts once per review. Distinct coverage counts each assignment and variant once across repeats. Some variants can be exposed by the same check. These are repeated trials on ten briefs, not independent product defects. The printer is a small deterministic exercise. Familiar Safeword variants and a different domain give complementary evidence with limited generality.

## Replay

From `experiments/harbor` with the [pinned setup](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md), use the [archived responses and observations](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/order.json.gz). These commands do not call a model.

```sh
../../scripts/dev .venv/bin/python -m unittest shared_reasoning.test_order
../../scripts/dev .venv/bin/python -m shared_reasoning.order
../../scripts/dev .venv/bin/python -m shared_reasoning.order --rebuild
```

For a fresh paid trial, run `../../scripts/dev .venv/bin/python -m shared_reasoning.run_order jobs/new-order` followed by `../../scripts/dev .venv/bin/python -m shared_reasoning.order --collect jobs/new-order`. Inspect `scored.json.gz` in the new job directory.
