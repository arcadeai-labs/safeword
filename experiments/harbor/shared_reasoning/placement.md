# When does scope discovery help?

**Try it selectively during implementation review when the reviewer can inspect source and run the proposed check.** No stage met the [criteria for automatic use](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/placement-plan.md). Only implementation review qualified for another trial. A general reviewer with source access found nearly as much and made fewer incorrect assumptions.

The [follow-up comparison](source.md) supplied the same code earlier. Source access helped at every stage, so there is no demonstrated advantage to waiting until implementation review.

## What each extra review found

The six Safeword reconciliation briefs ran three times each. The neutral draft, scenario review and test plan together caught **22 of 54** seeded fault opportunities. Each additional reviewer could propose one example or abstain. Each row starts from the same neutral work. The rows cannot be added together.

| Review point                               | General added | Guided added | Guided wins / ties / losses across 18 suites | Clean disagreements, general / guided | Estimated USD, general / guided |
| ------------------------------------------ | ------------: | -----------: | -------------------------------------------: | ------------------------------------: | ------------------------------: |
| Before scenario review                     |             1 |            2 |                                   1 / 16 / 1 |                                 2 / 4 |                     0.20 / 0.38 |
| After scenario review                      |             1 |            1 |                                   0 / 18 / 0 |                                 2 / 4 |                     0.23 / 0.39 |
| During test planning                       |             1 |            1 |                                   1 / 16 / 1 |                                 5 / 4 |                     0.23 / 0.40 |
| Implementation review with source excerpts |             6 |            7 |                                   2 / 15 / 1 |                                 0 / 2 |                     0.80 / 0.95 |

Only an example that passed on the clean engine and failed on a variant the **final** neutral plan missed earned credit. Each fault counted once per suite. Before scenario review, general reviewers also spotted three faults the neutral plan later caught, guided reviewers zero. After review, those numbers were two and one. Both early guided gains came from one retry example that checked both a user edit and an incomplete install.

The implementation reviewers read source in all 15 non-control sessions per arm. With the guide, final coverage reached **29/54**, versus **28/54** with general review. Each arm added two detections apiece for opting out, honoring redirected paths and preserving edited workflows. They caught the edited-workflow fault on different repeats, accounting for one win and one loss. The remaining win was a root ownership check. With the project namespace set to the repository root, full uninstall must preserve the repository's own `.gitignore`, even if its contents match the managed template. The guided reviewer caught that fault once in three attempts.

Both guided implementation disagreements assumed an interrupted upgrade would remove workflow A first. A separate clean-engine check showed that creating the missing principles file consumed the first action. Running an upgrade before disabling reviews made removal of A observable at the interruption. Keep the original disagreements visible and verify the setup before adopting the assertions. The [validation study](validation.md) covers how to handle disputed results.

## Limits and checks

- The first three stages saw progressively more of the frozen plan. Only implementation reviewers could read selected clean source. This design cannot separate timing from access to source. A useful next comparison would give the same source to the earlier reviewers. This study did not run native BDD, measure automatic activation or let early suggestions change later planning.
- All 24 additional reviews of the single-example control abstained. Each other reviewer proposed one example. All 120 proposals were executable. Of 63 neutral examples beyond starters, 57 passed and six disagreed with the clean engine.
- One planner supplied two examples. We retained the first in author order before scoring and archived both. Excluding that entire workflow repeat leaves implementation review ahead by six additions to five, with the same two disagreements and the same decision.
- After an interruption, four empty session directories had no recorded answer. We completed those two pairs and kept every saved response. Neither pair added a detection or a disagreement. All 198 responses are present, including 54 neutral sessions. Recorded cost estimates total **$4.21** including **$0.63** for the neutral work. Interrupted attempts with no meter are excluded.
- These are six familiar briefs, with repeated trials on one model (Sonnet 5.5, medium effort). A net gain of one detection warrants testing on new briefs before changing the workflow.

## Reproduce the result

The [archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/placement.json.gz) contains responses, prompt hashes, usage and observations for 154 distinct examples across briefs. From `experiments/harbor` with the [pinned setup](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md), run these offline checks.

```sh
../../scripts/dev .venv/bin/python -m unittest shared_reasoning.test_placement
../../scripts/dev .venv/bin/python -m shared_reasoning.placement
../../scripts/dev .venv/bin/python -m shared_reasoning.placement --rebuild
```

The last command rebuilds Safeword at `0fdcb4d7f` and compares every observation. A fresh paid run uses `../../scripts/dev .venv/bin/python -m shared_reasoning.run_placement jobs/new-placement` followed by `../../scripts/dev .venv/bin/python -m shared_reasoning.placement --collect jobs/new-placement`. Inspect the resulting `scored.json.gz` in the new job directory.
