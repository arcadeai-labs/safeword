# Does reading source help earlier reviewers?

**Yes. Give reviewers relevant source as soon as a draft exists.** Both kinds of reviewer caught more seeded faults with source at every stage. The earlier [placement study](placement.md) gave source only to implementation reviewers. With the same excerpts available earlier, implementation review lost its apparent advantage.

Keep the scope guide optional. It sometimes found a different risk, particularly ownership of files in the repository root. Across all four stages with source, both reviewer types added 27 detections. The guided reviewer proposed six checks that failed on the clean engine, versus one from general review.

## What the extra reviewer added

Each cell compares **without source → with source** for the same 18 suites. A win means access to source increased the number of additional faults caught in a suite. A tie can include different findings.

| Review point           | General detections | Guided detections | General wins / ties / losses | Guided wins / ties / losses |
| ---------------------- | -----------------: | ----------------: | ---------------------------: | --------------------------: |
| Before scenario review |              1 → 6 |             2 → 7 |                   5 / 13 / 0 |                  7 / 10 / 1 |
| After scenario review  |              1 → 7 |             1 → 6 |                   6 / 12 / 0 |                  5 / 13 / 0 |
| During test planning   |              1 → 8 |             1 → 7 |                   7 / 11 / 0 |                  6 / 12 / 0 |
| Implementation review  |              4 → 6 |             2 → 7 |                   3 / 14 / 1 |                  5 / 13 / 0 |

Source also reduced disagreements on the clean engine. Every group below had 72 review sessions, with 60 proposed examples and 12 abstentions on single-example controls. No proposal was invalid. Reviewers requested source in all 120 non-control sessions that offered it. All 144 new sessions completed at an estimated cost of $5.89.

| Reviewer                | Added detections across stages | Distinct suite and fault pairs | Early sightings covered later | Clean disagreements | Estimated review cost in USD |
| ----------------------- | -----------------------------: | -----------------------------: | ----------------------------: | ------------------: | ---------------------------: |
| General, without source |                              7 |                              4 |                             5 |                  11 |                         0.90 |
| General, with source    |                             27 |                             10 |                             3 |                   1 |                         3.17 |
| Guided, without source  |                              6 |                              4 |                             1 |                  18 |                         1.57 |
| Guided, with source     |                             27 |                             12 |                             2 |                   6 |                         3.83 |

The distinct count removes repeated sightings of the same fault in the same suite across stages. It describes the combined reach of four separate reviews. It does not predict the yield of a single pass.

## Where the guide helped

With source, the guide beat general review by one detection before scenario review and by one at implementation review. It trailed by one after scenario review and by one during planning. In both favorable stages it won on two suites, tied on 15 and lost on one. Both stages warrant further trials under the [original criteria](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/placement-plan.md). Neither qualified for automatic use because disagreements increased. Excluding the chain that exceeded the original planning budget left all eight source comparisons positive and the decision unchanged.

- **Ownership.** Guided reviewers checked that full uninstall preserves a repository's own `.gitignore` even when its bytes match a managed template. They caught this fault four times across the 12 path reviews with source. General reviewers caught it once. General reviewers caught more cases involving redirected paths, ten versus eight.
- **Ordering.** All seven source-assisted disagreements assumed the first action after disabling reviews would remove a workflow. In that setup creating a missing principles file came first. Verify the actual intermediate state before accepting an interruption test. The [validation study](validation.md) explains how to keep a disputed assertion visible.
- **Remaining gap.** Neither reviewer type added a detection on the brief about moving the principles file. These results support a targeted review of interactions between rules on fresh work, with examples executed against a safe fixture.

## What changed

We kept all 18 neutral histories from the [placement comparison](placement.md), including the original test choices, notes, stage boundaries and one-example limit for an additional reviewer. We paired each of the 144 completed reviews with a new Sonnet 5.5 session at medium effort. Earlier reviewers gained access to source and implementation reviewers lost it. The reviewer with the guide and the general reviewer each had the same access at each stage. The [plan](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/source-plan.md) specified the comparisons before the new sessions.

Source access meant a request to consult the code and read-only access to the same three clean excerpts of `reconcile.ts`, `schema.ts` and `configured-paths.ts`. The authors never saw the injected faults, execution results or the other proposals. Recorded reads show which files the model requested. They cannot establish how much of a file the model understood.

Each review branched independently. A proposed test earned credit for a fault if it passed on the clean engine, failed on that fault and added coverage beyond the same final neutral plan. The neutral plan caught 22 of 54 opportunities. An early discovery that planning would later catch received separate credit. Each fault counted once per suite. The same faults recur across stages and repeats, so the totals across stages describe review outcomes on repeated work.

The comparison uses six familiar briefs. Source availability came with explicit instructions to use it. Collection order was reversed at implementation review, but the two runs were separate. The results do not isolate access from prompting or establish how agents would behave in a live workflow.

## Reproduce the comparison

Use the [pinned setup](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md) from `experiments/harbor`. These commands use the [previous archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/placement.json.gz) and the [additional reviews](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/source.json.gz). Rebuilding verifies the clean source excerpts and reruns all examples against the pinned engines.

```sh
../../scripts/dev .venv/bin/python -m unittest shared_reasoning.test_source shared_reasoning.test_placement
../../scripts/dev .venv/bin/python -m shared_reasoning.source
../../scripts/dev .venv/bin/python -m shared_reasoning.source --rebuild
```

For a fresh paid comparison against the frozen placement reviews, run `../../scripts/dev .venv/bin/python -m shared_reasoning.run_source jobs/new-source`, then `../../scripts/dev .venv/bin/python -m shared_reasoning.source --collect jobs/new-source`. Inspect `scored.json.gz` in the new job directory.
