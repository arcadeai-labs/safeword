# Does asking about missing cases change the tests?

**The first revision missed both known hazards again.** The authors did consider interruptions and ownership. They still chose inputs where the omitted safeguards made no observable difference. A second, more concrete revision is evaluated [separately](followup/README.md). The [standalone skill trial](standalone/README.md) compares those examples with a dedicated scope discovery skill.

[Plan](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/scope/plan.md) · [Trial data](results.csv) · [Generated tests and observations](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/scope/evidence.json.gz) · [Reproduction](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/scope/RUN.md)

## Familiar cases

The first revision added questions about hidden safeguards, interactions and intervening actions to the expanded four-file guide. We repeated the four [prior briefs](../README.md) with the new guide. The baseline scores come from the archived run.

| Guidance       | Detections | Faults caught at least twice | Clean disagreements | Invalid scenarios |
| -------------- | ---------: | ---------------------------: | ------------------: | ----------------: |
| None           |      26/36 |                         9/12 |                6/57 |                 0 |
| Original       |      26/36 |                         9/12 |                0/57 |                 1 |
| Expanded       |      25/36 |                         8/12 |                2/56 |                 2 |
| First revision |      26/36 |                         9/12 |                0/55 |                 1 |

All three revised path suites used custom root ignore content. All three retry suites included intervening edits, but the second workflow already existed in those edit cases. The conditions that reveal the two faults never coincided. The revision kept all nine faults caught at least twice by the original. The three simple-control authors each chose one ordinary example.

## New cases

All four conditions ran concurrently on [two new briefs](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/scope/run.py) using the same API, shell restrictions and source excerpts. The six seeded changes were hidden from authors. Each cell counts detections out of three.

| Regression                                                  |      None |  Original |  Expanded | First revision |
| ----------------------------------------------------------- | --------: | --------: | --------: | -------------: |
| Full cleanup ignores a principles redirect                  |         1 |         1 |         0 |              0 |
| Legacy folder overrides an explicit or modern location      |         2 |         2 |         1 |              2 |
| A configured root cancels a file override                   |         3 |         0 |         2 |              2 |
| Opt-out deletes an edited workflow with a stale pin         |         3 |         3 |         1 |              2 |
| Cleanup skips the remaining workflow when the first is gone |         2 |         1 |         3 |              2 |
| A surviving workflow prevents recreation of the other       |         2 |         3 |         3 |              2 |
| **Total**                                                   | **13/18** | **10/18** | **10/18** |      **10/18** |
| Clean disagreements                                         |      7/36 |      6/35 |      6/35 |           8/36 |
| Invalid scenarios                                           |         0 |         0 |         1 |              1 |

The first revision caught five new faults at least twice, tying the no-guide baseline. It generated more clean disagreements than any baseline and never caught the redirect failure. It failed the [planned adoption criteria](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/scope/plan.md). Three attempts per brief provide limited evidence about future performance.

Six revised path tests expected stock principles content to survive full uninstall. That [comment and behavior conflict](../README.md#two-cautions-about-scoring) remains unresolved. Two revised toggle tests assumed the first action removed a workflow. In a fresh checkout the first planned action can create the principles template instead. The [diagnostics](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/diagnostics.py) verify both orders by checking the actual file changes at interruption.

The six calibration suites passed and all 36 author sessions completed without retries. No author claimed to cover all histories. Fresh builds reproduced all 818 scenario executions. The CLI estimated $2.529 for this round, including all four conditions for the two new briefs and the revised condition for the four familiar ones. These are executable scenario tests on an isolated schema. They do not measure tool choice or formally prove preservation.
