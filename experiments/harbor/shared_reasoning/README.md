# Did the shared reasoning guides retain Safeword’s behavior?

**Initial finding.** Hold the rollout of 0.5.0. The assembled scope guide caught more Safeword faults but missed two interactions the earlier guide caught consistently. The assembled decision guide produced more usable handoffs but made one fewer correct choice in each format. Three repeats can flag a regression for investigation. They cannot establish which guide is generally better.

The [follow-up](followup.md) tested two revisions and retained the evidence-first decision guide in the local 0.5.1 snapshot.

The [second-pass study](second_pass.md) then tested whether a separate reviewer could add missing checks without replacing any original tests.

The [validation study](validation.md) checked how to handle questionable suggestions. The [placement study](placement.md) compared extra reviews at four points from draft scenarios through implementation review. The [source comparison](source.md) then tested every stage both with and without the same source excerpts. The [short prompt trial](short.md) checked which discoveries survived when the guide was reduced to 86 words. The [action-order trial](order.md) tested two of those sentences on fresh assignments and checked whether the resulting tests could detect a missed interruption. The [single-sentence trial](pause.md) made that distinction the primary measure and checked whether the proposed tests still exercised the requested behavior. The [follow-up trial](intent.md) required the same test to detect a missed pause and protect the original behavior.

The comparison used the templates in `7e63e118b` and the local Safeword templates assembled from Arcade Reasoning 0.5.0. The [evidence](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/evidence.json.gz) contains both versions, prompts or prompt hashes, answers, costs and observations. The run used Claude Code 2.1.337 and Sonnet 5.5 at medium effort, with three fresh sessions per brief and guide. Each session received the full guide inline. This tests behavior after invocation. Activation, live research, installed hooks and the general employee version were outside the comparison.

## Scope discovery

The [requirement check across all 108 reviews](requirements.md) verified 22, 22 and 23 of 30 substantive requests. All nine retirement proposals missed at least one condition.

The [preview requirement check](requirement-probe.md) shows how a test can detect every seeded fault while missing a write. It binds the report and both disk observations to the same preview.

The [selective-use trial](selective.md) compared three approaches on 12 fresh assignments. All three caught both the missed pause and the requested defect in 15 of 18 interruption reviews.

A hit requires a legal assertion that passes on the clean engine and fails on the faulty one. A fault counts once per suite. The table includes the simple controls. Both guides passed all nine each with one example per control.

| Existing fixture                                              | Previous hits | Shared hits | Previous clean disagreements | Shared clean disagreements |
| ------------------------------------------------------------- | ------------: | ----------: | ---------------------------: | -------------------------: |
| [Safeword reconciliation](../reconcile_bench/scope/README.md) |         44/54 |       47/54 |                        10/92 |                       7/91 |
| [Museum](../scope_transfer/README.md)                         |         28/39 |       27/39 |                         0/39 |                       0/39 |
| [Laundry](../scope_transfer/validity/README.md)               |         29/39 |       29/39 |                         0/38 |                       0/39 |

The earlier guide also produced one invalid laundry example. The shared guide produced none. Most Safeword disagreements involved whether full uninstall preserves stock templates, a [known contract ambiguity](../reconcile_bench/README.md). These counts measure agreement with one historical implementation.

Following the earlier retention check, flag any fault detected at least twice before and fewer than twice afterward.

- Safeword retained all 15 such faults and added a nested path override (1 to 3). Both versions missed the user-owned root file with stock content in all three attempts.
- Museum lost the same-day move overriding a temporary placement (2 to 0). The shared suites tried same-day moves after closing, when the temporary placement could never win.
- Laundry lost the wool-specific capacity limit (3 to 1) while gaining the water versus soap priority check (0 to 2). A locked, fully paid 6 kg wool wash isolates the lower limit.

Before retesting, ask the author to make both competing rules active at once and ensure each could independently change the observation. Test that instruction on fresh contracts. These fixtures are now familiar.

## Figure it out

Three pairs of fictional engineering decisions varied one fact per pair. The signed evidence in the prompt was sufficient. The correct choices switch when capacity rises from 325 to 330 jobs per minute, reader 3 leaves the binding support list, or successful upgrades rise from 1,989 to 1,990 of 2,000. The latter meets the inclusive 99.5% gate exactly.

| Result across 18 decisions per column                                                   | Previous JSON | Shared JSON | Previous prose | Shared prose |
| --------------------------------------------------------------------------------------- | ------------: | ----------: | -------------: | -----------: |
| Correct choice field or prose headline                                                  |            13 |          12 |             14 |           13 |
| Both sides of a pair correct, out of 9                                                  |             4 |           3 |              5 |            4 |
| Final line matches the [re-entry hook](../../../plugin/templates/hooks/stop-reentry.ts) |             0 |          18 |             12 |           18 |
| Within the requested 150 words                                                          |            11 |           6 |             14 |            6 |
| Median words                                                                            |         142.5 |         168 |          145.5 |        162.5 |

The initial run required a choice field and a complete reply. The second run removed the JSON requirement after observing inconsistent answers. Count the first named option in prose, since each reply opens with a decision. Word counts split on whitespace. The handoff check measures syntax only.

Both guides solved all queue cases. On the exact threshold, all 12 replies led with Hold and later corrected to Ship. All six structured choices stayed Hold. The one-choice difference in each format came from the support-list case. The shared guide more often kept the larger file format after reader 3 left support. It also sometimes asked for confirmation of facts the packet already guaranteed.

Test a short instruction to calculate the governing condition before drafting the recommendation. Require a final consistency check across the selected option, headline, supporting calculation and handoff. Check whether a real action fits the user’s length limit.

## Verify the evidence

The 84 scope and 72 decision sessions cost an estimated $3.82 in CLI usage. There were no model retries. All 14 Harbor calibration tasks earned full reward. The reconciliation author originally treated a trailing CLI task summary as the result. All 36 sessions produced one successful result each with the expected model and no permission denials. We recovered those original answers from the logs, validated permitted reads and graded them locally against the same builds. The [parser test](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/test_agent.py) covers that failure. The archive omits raw logs and replaces a personal name in replies with `[owner]`.

From `experiments/harbor`, run the following with the [pinned prerequisites](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md). The first command rechecks prompts, scores and the museum and laundry fixtures. The second also rebuilds and runs the Safeword engines. Neither makes model calls.

```sh
.venv/bin/python -m shared_reasoning.replay
../../scripts/dev .venv/bin/python -m shared_reasoning.replay --rebuild
```
