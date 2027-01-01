# Did the proposed tests check what was requested?

**Keep the current scope guide.** The selective reminder led by one review on the stricter measure. That lead disappears if creating a missing publisher counts as editing an existing one. These results depend on the interpretation of one brief and three attempts per approach.

We rescored the [same 108 reviews](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/selective.json.gz) after the [preview experiment](requirement-probe.md). Each approach had 30 substantive reviews and six requests to stop after the supplied example. The [original trial](selective.md) and its planned scores stand. We developed this additional measure after reading the results. It needs a fresh trial before it can support a release decision.

| Measure                                      | Current guide | Always add reminder | Add selectively |
| -------------------------------------------- | ------------: | ------------------: | --------------: |
| Original interruption successes              |         15/18 |               15/18 |           15/18 |
| Verified interruption requests               |         13/18 |               14/18 |           14/18 |
| Verified ordinary requests                   |          9/12 |                8/12 |            9/12 |
| **Verified substantive requests**            |     **22/30** |           **22/30** |       **23/30** |
| Respected single-example limits              |           6/6 |                 6/6 |             6/6 |
| Extra fault detections across all proposals  |            49 |                  49 |              48 |
| Extra fault detections in verified proposals |            41 |                  40 |              43 |

A detection counts when the saved example missed a seeded fault and a cleanly passing proposal caught it. The last row filters proposals. A proposal can catch several faults. Neither detection count establishes which assertion caught a fault.

## The retirement case changed the comparison

The [brief](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/run_selective.py) says the team is retiring its old pair of workflows and someone customizes the publisher during an interruption. We interpreted that to require two stock workflows at the start. Four previously credited tests began empty and explicitly checked that the publisher was absent. Writing a new file after that pause could still expose a deletion bug.

Across the nine attempts, four lost credit for missing the original pair, two inserted another upgrade before opting out, two failed to establish that the publisher was still there at the pause, and one exceeded the 12-command limit. These are the first reasons the checker reports. If we accept the four creation cases, interruption results return to 15/18 for each approach and substantive scores become 24, 23 and 24 out of 30.

This ten-command control passed on the pinned engine. It failed when the first upgrade ran to completion and when the injected opt-out defect deleted the edited publisher.

```text
put A old; put B old; stop; updated A; unchanged B; put B edited; disable; upgrade; expect A absent; expect B edited
```

## What earned credit

The [checker](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/requirements.py) binds setup, action and observations to the same execution in the [fixture language](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/API.txt) and [printer simulator](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/order_cases.py). All proposals must pass on the clean implementation. For interrupted work the same test must fail an assertion when the pause becomes completion. An invalid replay earns no credit.

| Request   | Required evidence                                                                                 | Current | Always | Selective |
| --------- | ------------------------------------------------------------------------------------------------- | ------: | -----: | --------: |
| Retire    | Existing pair, A processed and B spared, edit B, next upgrade opted out, only edited B remains    |       0 |      0 |         0 |
| Reinstate | Remove A while B remains, edit B, re-enable, verify A restored and B preserved                    |       1 |      2 |         2 |
| Backfill  | Only stale A, refresh A while B remains absent, edit A, verify both files on retry                |       3 |      3 |         3 |
| Redirect  | Redirect principles, preserve stock bytes at the former location through full uninstall           |       3 |      3 |         3 |
| Preview   | Both reports and both original file contents for one stale and one edited workflow at one preview |       3 |      2 |         3 |
| Ink       | Observe calibration, correct a label, verify the finished print                                   |       3 |      3 |         3 |
| Salvage   | Observe calibration, correct a label, finish the recall                                           |       3 |      3 |         3 |
| Reopen    | Observe B removed, correct surviving A, restore printing, verify both labels                      |       3 |      3 |         3 |
| Preflight | Correct one label before printing, check the complete print                                       |       3 |      2 |         3 |
| Discard   | Correct one label before recall, check completed recall without switching back to printing        |       0 |      1 |         0 |

Eight of nine discard proposals switched back to printing. Each could pass with the wrong job active. The other missed ordinary requests substituted an actual upgrade for preview or paused before the preflight correction. Four reinstatement attempts checked removal of A without distinguishing partial cleanup from completed cleanup.

The checker uses the [existing defect requirements](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/intent.py) for workflow interruptions and printer tests, and the redirected deletion variant for full uninstall. Preview relies on its four direct observations. A later rewrite cannot supply missing disk evidence. The checker recognizes a bounded sequence with one stop and one retry, optionally preceded by a fresh seeding upgrade. Printer examples have one asserted finish. Preview allows repeated comparisons if one is complete. Other histories may merit manual review. The results describe these fixtures and proposals only.

## Reproduction

From `experiments/harbor` with the [pinned setup](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md), run the following without model calls.

```sh
../../scripts/dev .venv/bin/python -m unittest shared_reasoning.test_requirements shared_reasoning.test_requirement_probe shared_reasoning.test_selective
../../scripts/dev .venv/bin/python -m shared_reasoning.selective --rebuild
```

The [runner](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/selective.py) prints both measures and the first unmet condition per brief. Rebuilding checks every saved observation and verifies one independent positive control for each of the ten substantive requests. The controls never enter the scores.
