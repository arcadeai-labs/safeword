# Can an interruption test protect the original behavior too?

**Try the sentence selectively on interruption work. Keep the shipped guide unchanged.** The new wording improved the joint score from **21/28 to 25/28**. It missed the [criteria for a wider rollout](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/intent-plan.md) when applied to every request. The only distinct finding it lost involved cleanup after a path change, a task with no interruption.

> Demonstrate that the interruption matters, while preserving the original behavior the test was intended to verify.

## What the same test caught

Each cell counts reviews whose additional example caught both a missed pause and a separate failure of the requested behavior. The two domains together produced five wins, 22 ties and one loss for the new wording.

| Request                             | Current guide | With sentence |
| ----------------------------------- | ------------: | ------------: |
| Opt out during upgrade              |           2/4 |           3/4 |
| Reverse incomplete removal          |           1/4 |           3/4 |
| Edit an outdated workflow and retry |           4/4 |           4/4 |
| **Safeword**                        |      **7/12** |     **10/12** |
| First print                         |           4/4 |           4/4 |
| Label priority                      |           4/4 |           4/4 |
| Recall printed labels               |           2/4 |           3/4 |
| Reverse a recall                    |           4/4 |           4/4 |
| **Printer**                         |     **14/16** |     **15/16** |

Across all 28 requests, the revised examples detected 26 missed pauses and 27 failures of the requested behavior. All 28 passed cleanly and exercised a pause. Two Safeword examples checked that the first removal occurred without verifying that the second workflow was still there. Both still passed when the operation finished before the edit.

On the printer, one revised example switched back to printing before removal finished. The other three recall tests kept removal active and detected erasure of a hand correction. The [previous sentence](pause.md) achieved 0/4 on that joint measure. Rescoring those archived sessions yielded 10/12 on Safeword and 12/16 on the printer. The current-guide scores also varied between runs, so the comparison with earlier wording is descriptive.

## What kept it from passing

| Measure                             | Current guide | With sentence |
| ----------------------------------- | ------------: | ------------: |
| Safeword seeded detections          |            19 |            18 |
| Printer seeded detections           |            31 |            35 |
| Distinct assignment and fault pairs |            15 |            14 |
| Disagreements on clean code         |             3 |             4 |
| Single-example controls respected   |           8/8 |           8/8 |
| Estimated cost in USD               |          0.89 |          1.02 |

- **Safeword.** The only loss came from one control-arm review that tested a redirected principles file during full cleanup. Three other current-guide reviews and all four revised reviews expected an unredirected stock principles file to survive. The pinned engine removed it. The intended ownership rule remains open. Four repeats cannot establish that the added sentence caused this difference.
- **Printer.** Detection of a missing reprint increased from 1/4 to 4/4 and erasure of a correction from 2/4 to 3/4. Other seeded detection totals held steady.
- **Selective use.** As an exploratory calculation, choosing the revised responses for the seven interruption briefs and the original responses for the other three gives 54 seeded detections, all 15 distinct findings and three clean disagreements. This combines existing results after grading. A fresh trial would need to test how reliably a reviewer identifies when to use the instruction.

All 80 sessions finished without retries. Both versions respected the single-check controls, requested source in all 16 non-control Safeword sessions, and submitted no invalid examples. No uninterrupted replay was invalid. Estimated total cost was $1.91.

## Design and replay

The [plan](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/intent-plan.md) specifies the fault and action sequence each test had to exercise. Both arms used fresh Sonnet 5.5 sessions at medium effort on the same ten assignments. The reviewer saw a passing example, the request, source and a budget of one extra test. We randomly ordered four pairs per assignment. The prompt hashes for all control sessions matched the previous trial. Only the sentence above changed in the candidate prompts.

For each of 28 interruption requests per version, a joint success requires a clean pass and two independent results on the same proposed test.

1. The first partial operation is replaced with a complete operation, leaving later steps unchanged. At least one assertion must fail. Invalid replays get no credit.
2. A separate implementation with a seeded fault violates the requested behavior and the test detects it. The sequence must include the requested edit before resumption. The [scorer](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/intent.py) checks the task-specific requirements, including restoration after changing one's mind and a hand correction while removal is active.

A skipped or broken test stays in the denominator. The broader fault count includes any seeded fault the saved example missed, once per review. Distinct coverage counts each assignment and fault once across repeats. Reusing these briefs lets us inspect the earlier failure, but does not test transfer to unfamiliar tasks.

From `experiments/harbor` with the [pinned setup](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md), run these offline checks against the [archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/intent.json.gz). Use `--pause` in place of `--intent` to apply the joint score to the previous archive.

```sh
../../scripts/dev .venv/bin/python -m unittest shared_reasoning.test_intent shared_reasoning.test_order
../../scripts/dev .venv/bin/python -m shared_reasoning.order --intent
../../scripts/dev .venv/bin/python -m shared_reasoning.order --intent --rebuild
```

For a new paid comparison, use `../../scripts/dev .venv/bin/python -m shared_reasoning.run_order --intent jobs/new-intent`, then `../../scripts/dev .venv/bin/python -m shared_reasoning.order --intent --collect jobs/new-intent`. Inspect `scored.json.gz` in the new job directory.
