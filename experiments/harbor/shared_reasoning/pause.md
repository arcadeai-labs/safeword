# Can a single sentence make interruptions observable?

**It helped Safeword, but the printer tests lost a distinct failure mode.** Keep the current skill unchanged. This addition is promising for interrupted upgrades. A broader trial should also check that the suggested sequence still exercises the original request.

> When interruption matters, demonstrate that the test would notice if the operation ran straight through.

## Missed pauses

The [plan](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/pause-plan.md) counts every request for interruption coverage. Each entry is the number of proposed tests that failed an assertion when we let the first partial operation finish, out of four reviews.

| Scenario                               | Current guide | With sentence |
| -------------------------------------- | ------------: | ------------: |
| Opt out during upgrade                 |           0/4 |           2/4 |
| Reverse an incomplete removal          |           0/4 |           4/4 |
| Edit an outdated workflow before retry |           4/4 |           4/4 |
| **Safeword total**                     |      **4/12** |     **10/12** |
| First print                            |           4/4 |           4/4 |
| Label priority                         |           4/4 |           4/4 |
| Recall printed labels                  |           3/4 |           2/4 |
| Reverse a recall                       |           4/4 |           4/4 |
| **Printer total**                      |     **15/16** |     **14/16** |

Safeword had six paired wins, six ties and no losses. All 12 proposals per arm included a pause. Eleven passed cleanly with the current guide and all twelve passed with the sentence. The largest difference came when a team changed its mind about removing two workflows. Checking that A disappeared still passes after both disappear. All four revised tests also checked that **B was still present before the edit**. Editing B could otherwise recreate it and hide a completed removal.

The printer had one paired win, thirteen ties and two losses. All 16 proposals per arm paused and passed cleanly. Completing the first operation made the second pause illegal in one original and two revised replays. These received no credit under the planned rule. In a separate check, both revised examples had already failed an assertion before the illegal step. The original had no earlier assertion. Stopping at the first failure would score 15/16 versus 16/16. This scoring detail does not explain the lost fault below.

## Fault coverage

| Measure                                                 | Current guide | With sentence |
| ------------------------------------------------------- | ------------: | ------------: |
| Safeword seeded detections                              |            17 |            18 |
| Printer seeded detections                               |            32 |            32 |
| Distinct assignment and fault pairs across both domains |            14 |            13 |
| Clean disagreements                                     |             5 |             4 |
| Single-example controls respected                       |           8/8 |           8/8 |
| Estimated USD                                           |          0.90 |          1.03 |

The printer total hides a trade. Detection of a missing reprint improved from 1/4 to 4/4, but detection of **erasure of a hand correction during recall** dropped from 3/4 to 0/4. In all four revised recall examples the operator either resumed printing before finishing the recall or corrected a label after the recall had finished. None tested the correction while removal was still active. This alone misses the planned threshold, even under the more generous replay rule.

A witness is `S=1pp B F=10h`. After calibration both printed labels are still present. Correct B by hand, then finish the recall with removal still active. A should disappear and B should retain the correction. The example distinguishes both an uninterrupted operation and the erasure fault.

On Safeword, catching removal of a customized workflow improved from 3/4 to 4/4. The remaining seeded detection counts stayed equal. Both versions disagreed with the pinned engine four times on removal of a stock principles file at the repository root. The original also assumed a workflow would be removed before unrelated setup work. See the [earlier trial](order.md) for the ownership question.

All 80 sessions completed, with no retries or invalid submitted examples. Neither arm skipped a requested test. All 16 non-control Safeword sessions per arm requested source. The printer planner was included inline. Total estimated cost was $1.93. The earlier current-guide result was 8/12 on Safeword under this denominator, so the size of the improvement needs confirmation on new assignments.

## How we tested it

We ran 40 new matched pairs on the [ten familiar assignments](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/order_cases.py). Each brief ran four times with the full guide and four times with the full guide plus the [single sentence](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/pause-plan.md). Sonnet 5.5 ran at medium effort in randomized order. The original and new control prompts matched, as did the Safeword source snapshot. The earlier two-sentence reminder was absent. Reviewers could propose one test beyond the frozen example or abstain.

The primary score includes every assignment asking for interruption coverage. First the proposed test must pass on the clean engine. We then replace the first Safeword `stop` with `upgrade` or the first printer `S` with `F`. The remaining steps and assertions are unchanged. An assertion failure earns credit. A missing pause, invalid example, abstention or wrong clean expectation earns none. This checks whether the test distinguishes a pause from completion. It does not establish that it distinguishes every possible stopping point.

Seeded detections are counted separately. A passing test must expose a seeded variant that the saved example missed. A variant counts once per review, and the same assignment and variant count once across repeats for distinct coverage. The study is descriptive. We chose the wording after seeing earlier results on these tasks.

## Replay

From `experiments/harbor` with the [pinned setup](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md), use the [archived responses and observations](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/pause.json.gz). Rebuilding checks the source, the original and seeded test runs, and the uninterrupted replays. These commands make no model calls.

```sh
../../scripts/dev .venv/bin/python -m unittest shared_reasoning.test_order
../../scripts/dev .venv/bin/python -m shared_reasoning.order --pause
../../scripts/dev .venv/bin/python -m shared_reasoning.order --pause --rebuild
```

For a fresh paid comparison, run `../../scripts/dev .venv/bin/python -m shared_reasoning.run_order --pause jobs/new-pause`, then `../../scripts/dev .venv/bin/python -m shared_reasoning.order --pause --collect jobs/new-pause`. Inspect the resulting `scored.json.gz` in the job directory.
