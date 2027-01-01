# Worked examples improved retry coverage at a cost

**Keep the revision under evaluation.** All three authors caught the intervening edit after an interrupted upgrade. One caught the ownership failure. Preview coverage fell, and the generated tests disagreed with clean code more often. The revision fails the [adoption criteria](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/scope/plan.md).

[Skill source](../../../../../packages/cli/templates/skills/formal-methods/SKILL.md) · [Follow-up plan](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/scope/followup/plan.md) · [Trial results](results.csv) · [Suites and observations](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/scope/followup/evidence.json.gz) · [Replay instructions](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/scope/RUN.md)

The [first revision](../README.md) asked scope questions but missed both hazards. The follow-up asked authors to write distinguishing cases first and gave concrete examples. The team had already seen the answers. This measures whether the examples change the tests on familiar cases. Generalization to other systems remains untested.

## Four original briefs

| Fault                                            |  Original |  Expanded | First revision | Worked examples |
| ------------------------------------------------ | --------: | --------: | -------------: | --------------: |
| Ignores stale pin                                |         3 |         3 |              3 |               3 |
| Overwrites edited pin                            |         3 |         3 |              3 |               3 |
| Removes customization on opt-out                 |         3 |         3 |              3 |               3 |
| Omits preview update                             |         3 |         3 |              2 |               1 |
| Skips missing second workflow                    |         1 |         1 |              1 |               3 |
| Skips stale second workflow                      |         3 |         3 |              2 |               2 |
| Overwrites edit while second workflow is missing |         0 |         0 |              0 |               3 |
| Ignores principles override                      |         3 |         3 |              3 |               3 |
| Removes root ignore file matching stock content  |         0 |         0 |              0 |               1 |
| Forces default namespace                         |         2 |         1 |              3 |               2 |
| Deletes customized knowledge                     |         3 |         3 |              3 |               2 |
| Skips first principles creation                  |         2 |         2 |              3 |               2 |
| **Total**                                        | **26/36** | **25/36** |      **26/36** |       **28/36** |
| Clean disagreements                              |      0/57 |      2/56 |           0/55 |           10/56 |
| Invalid scenarios                                |         1 |         2 |              1 |               2 |

Each cell counts suites out of three. The worked examples brought missing-file recovery and the intervening edit above the two-of-three threshold. Preview fell below it. All three simple-control authors still chose one ordinary example.

## Two additional briefs

The six faults below were unseen in the [first revision trial](../README.md#new-cases). They were familiar in this follow-up.

| Fault                                            |  Original |  Expanded | First revision | Worked examples |
| ------------------------------------------------ | --------: | --------: | -------------: | --------------: |
| Redirect ignored during full cleanup             |         1 |         0 |              0 |               3 |
| Legacy folder overrides the preferred location   |         2 |         1 |              2 |               2 |
| Configured root cancels file override            |         0 |         2 |              2 |               2 |
| Removes edited workflow with stale pin           |         3 |         1 |              2 |               0 |
| Leaves second workflow after interrupted cleanup |         1 |         3 |              2 |               1 |
| Skips missing workflow on re-enable              |         3 |         3 |              2 |               2 |
| **Total**                                        | **10/18** | **10/18** |      **10/18** |       **10/18** |
| Clean disagreements                              |      6/35 |      6/35 |           8/36 |            7/36 |
| Invalid scenarios                                |         0 |         1 |              1 |               0 |

## Why the clean checks matter

Of 92 submitted scenarios, 17 failed on clean code. Thirteen expected an unchanged principles template to survive full uninstall. The [existing comment and implementation disagree](../../README.md#two-cautions-about-scoring). Establish ownership independently before expecting protection. Four assumed the first file operation removed a workflow. In a fresh project the first operation could instead create the principles scaffold. Inspect the applied action before testing recovery.

Two more scenarios were invalid. One exceeded 12 commands and the other asserted absence before any operation, a [known fixture restriction](../../README.md#two-cautions-about-scoring). Neither received credit. No suite claimed exhaustive coverage.

The 18 new sessions used the same pinned code, three source excerpts and engine builds as the first revision. The CLI estimated $1.526 for the follow-up and $4.055 across both revision rounds. All 398 follow-up scenario executions reproduced on fresh builds. These are seeded faults in isolated builds. The scores do not establish a defect in released Safeword.
