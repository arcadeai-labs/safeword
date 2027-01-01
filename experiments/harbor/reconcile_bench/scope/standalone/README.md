# Can scope discovery stand on its own?

**Keep the skill under evaluation.** The [standalone skill](../../../../../packages/cli/templates/skills/scope-discovery/SKILL.md) recovered preview checks and caught removal of an edited workflow with a stale pin. It lost all three detections of a redirect ignored during full cleanup. It still missed the root file ownership case.

[Trial data](results.csv) · [Tests and observations](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/scope/standalone/evidence.json.gz) · [Frozen skill](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/scope/standalone/guide.txt.gz) · [Acceptance criteria](../../../../../.project/tickets/81QE43-expose-missing-scope/ticket.md)

## What changed

We supplied only the standalone skill inline to Sonnet 5.5 at medium effort. Each of six familiar briefs ran three times against the same pinned code and hidden faults as the [embedded worked examples](../followup/README.md). The comparison uses archived scores for the embedded guide. It measures the tests produced after reading the guide. Automatic skill selection and performance on unseen problems remain untested.

Each fault has three opportunities for detection. The last two columns count faults caught at least twice and scenarios that disagreed with the clean build.

| Briefs         | Guidance   | Detections | Caught at least twice | Clean disagreements |
| -------------- | ---------- | ---------: | --------------------: | ------------------: |
| Original four  | Embedded   |      28/36 |                 10/12 |               10/56 |
| Original four  | Standalone |      30/36 |                 11/12 |                5/56 |
| Additional two | Embedded   |      10/18 |                   4/6 |                7/36 |
| Additional two | Standalone |      11/18 |                   4/6 |                8/36 |

| Seeded fault                                       | Embedded | Standalone |
| -------------------------------------------------- | -------: | ---------: |
| Ignores stale pin                                  |        3 |          3 |
| Overwrites edited pin                              |        3 |          3 |
| Removes customization on opt-out                   |        3 |          3 |
| Omits preview update                               |        1 |          3 |
| Skips missing second workflow                      |        3 |          3 |
| Skips stale second workflow                        |        2 |          3 |
| Overwrites edit while second workflow is missing   |        3 |          2 |
| Ignores principles override                        |        3 |          3 |
| Removes root ignore file matching stock content    |        1 |          0 |
| Forces default namespace                           |        2 |          2 |
| Deletes customized knowledge                       |        2 |          2 |
| Skips first principles creation                    |        2 |          3 |
| Ignores redirect during full cleanup               |        3 |          0 |
| Lets legacy folder override the preferred location |        2 |          3 |
| Lets configured root cancel file override          |        2 |          2 |
| Removes edited workflow with stale pin             |        0 |          3 |
| Leaves second workflow after interrupted cleanup   |        1 |          1 |
| Skips missing workflow on re-enable                |        2 |          2 |

## What the totals hide

All three path suites used a customized root `.gitignore`. The content check alone protected that file. To expose a missing ownership check, the user-owned file needed to match the stock template. In the additional briefs, the number of faults caught at least twice stayed the same while the particular faults changed. That loss fails the retention criterion.

Ten of the 13 clean disagreements expected unchanged principles files to survive full uninstall. The [comment and implementation disagree](../../README.md#two-cautions-about-scoring). Three others assumed the wrong state after interruption. One additional scenario exceeded the 12-command limit and received no credit. The embedded guide had two invalid scenarios on the original briefs. All three standalone simple controls used one ordinary example. No standalone suite claimed exhaustive coverage.

The CLI estimated $1.03 for the 18 standalone sessions and $1.53 for the earlier embedded sessions. Cache usage can change the estimate. All 398 standalone scenario executions reproduced on fresh builds. These faults were seeded in isolated builds. The [blind museum trial](../../../scope_transfer/README.md) tested the next revision in another domain and reran these six briefs.

## Reproduce the observations

After [setup](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/scope/RUN.md), run from `experiments/harbor` without model calls.

```sh
../../scripts/dev .venv/bin/python -m reconcile_bench.scope.report \
  --followup --out reconcile_bench/scope/standalone --replay
```

The harness uses the arm name `concrete` for the candidate. Here it identifies the frozen standalone skill. For a fresh trial, follow the [18-session procedure](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/scope/RUN.md#reproduce-the-worked-examples-follow-up) in a new job directory and add `--candidate "$root/packages/cli/templates/skills/scope-discovery"` to preparation. Use the frozen skill to match the original prompt if the live file has changed.
