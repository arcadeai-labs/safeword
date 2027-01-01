# Can a short prompt replace the full scope guide?

**Keep the full guide available.** The 86-word prompt found more faults across repeated reviews and made fewer incorrect assumptions. It kept only one of the three distinct discoveries the 1,201-word guide added beyond general review. It also exceeded an explicit scope limit once. Both results missed the [criteria set before the run](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/short-plan.md).

## Results

| Reviewer with source | Added detections | Distinct suite and fault pairs | Clean disagreements | Single-check controls respected | Estimated USD |
| -------------------- | ---------------: | -----------------------------: | ------------------: | ------------------------------: | ------------: |
| General              |               27 |                             10 |                   1 |                           12/12 |          3.17 |
| Full guide           |               27 |                             12 |                   6 |                           12/12 |          3.83 |
| Short prompt         |               31 |                             11 |                   1 |                           11/12 |          3.30 |

Each reviewer had 72 opportunities. The short prompt won seven, tied 62 and lost three against each comparator by number of additional detections. A tie can hide different findings. All 72 new sessions finished without retries. The short reviewer requested source in 61 sessions, including one control, and proposed 61 executable examples. The other reviewers each requested source in 60 sessions and proposed 60 executable examples. No group submitted an invalid test.

| Review point           | General | Full guide | Short prompt |
| ---------------------- | ------: | ---------: | -----------: |
| Before scenario review |       6 |          7 |            7 |
| After scenario review  |       7 |          6 |            8 |
| During test planning   |       8 |          7 |            8 |
| Implementation review  |       6 |          7 |            8 |

## What changed

The higher total mostly reflects **repeated detection of the same edited-workflow fault**. A suite is one brief and one repeat. Counting each fault only once per suite across the four review points gives a better picture of what was preserved.

| Seeded fault                                                           | General | Full guide | Short prompt |
| ---------------------------------------------------------------------- | ------: | ---------: | -----------: |
| Remove an edited workflow with an old version pin                      |       7 |          6 |           12 |
| Ignore an explicit path override                                       |      10 |          8 |            8 |
| Delete a customized workflow when reviews are disabled                 |       8 |          8 |            8 |
| Remove the repository's own ignore file                                |       1 |          4 |            1 |
| Overwrite a user edit made between interruption and retry              |       0 |          1 |            0 |
| Fail to restore a missing file during retry                            |       1 |          0 |            0 |
| Ignore the legacy project directory                                    |       0 |          0 |            1 |
| Delete the old principles file after redirection during full uninstall |       0 |          0 |            1 |

- **Retention.** The short prompt kept 9 of the full guide's 12 distinct suite and fault pairs. Of three the general reviewer missed, it preserved one repository ownership case. It lost another ownership case and the edit between interruption and retry. Requiring the same review point as well, it matched 18 of 27 full-guide detections, including 3 of 9 absent from general review at that point.
- **New coverage.** The short prompt exposed two gaps neither comparator added. One concerned the legacy directory. The other concerned cleanup after redirection, the first additional detection on the moving-principles brief. That check passed on the pinned engine. The intended product behavior for stock templates during full uninstall still needs confirmation.
- **Remaining errors.** The sole disagreement assumed removal happened before creating a missing principles file. In a separate control, the reviewer proposed a redirected-path test after the requested default-path example was already present. The extra example earned no detection credit.
- **Sensitivity.** Excluding the original over-budget workflow chain left 27 short versus 23 full detections and the same one of three distinctive discoveries retained. The decision holds.

A useful follow-up would keep the short prompt's instruction to trace the starting state and action order, then test whether that instruction improves the full guide on fresh work. This comparison changed several instructions at once and cannot identify which one reduced disagreements.

## How to reproduce it

The [plan and exact candidate](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/short-plan.md) were frozen before collection. We reused 18 neutral plans and the 144 source-assisted general and full-guide reviews from the [source comparison](source.md). The [new archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/short.json.gz) adds one short-prompt session per suite at each of four review points. The model, medium effort, one-example budget, request, history, instructions to read source and clean excerpts stayed fixed. No author saw a grading result. The new sessions ran separately, so generation variability and collection order may affect the differences.

An example earns credit only if it passes on the clean implementation and fails on a seeded fault missed by the final neutral suite. The grader reruns all three groups together. These six briefs were already familiar when we wrote the prompt. This tests the proposed wording on those cases and leaves generalization to new work open.

From `experiments/harbor` with the [pinned setup](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md), these commands use no model calls.

```sh
../../scripts/dev .venv/bin/python -m unittest shared_reasoning.test_short
../../scripts/dev .venv/bin/python -m shared_reasoning.short
../../scripts/dev .venv/bin/python -m shared_reasoning.short --rebuild
```

For a fresh paid run, use `../../scripts/dev .venv/bin/python -m shared_reasoning.run_source --short jobs/new-short`, then `../../scripts/dev .venv/bin/python -m shared_reasoning.short --collect jobs/new-short`. Inspect the resulting `scored.json.gz` in the job directory.
