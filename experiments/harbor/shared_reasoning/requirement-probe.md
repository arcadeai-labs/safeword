# Can a preview test earn full marks while missing a write?

**Yes.** In a bounded set of 60 tests, 16 caught all three existing preview faults. Twelve of those left at least one promised result unchecked. Even adding four separate faults can give false confidence when the assertions concern different previews.

## Scope discovery

The [preview assignment](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/run_selective.py) asks the reviewer to compare a stale stock workflow with a team-edited one, preview only, then verify both the report and the files. The [fixture contract](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/API.txt) distinguishes reported changes from the bytes on disk. An operator relying on the preview needs four observations from the same setup.

| Workflow          | Expected preview report | Expected disk contents |
| ----------------- | ----------------------- | ---------------------- |
| Stale, unmodified | Would update            | Original stale bytes   |
| Team-edited       | No change               | Original edited bytes  |

A report-only test can miss writes. A test that restores the old bytes before inspecting them can hide a write even with assertions for all four observations. And a second preview can hide which setup each observation concerns. The proposed rule for this comparison gives full credit only when one eligible preview has all four observations, each file is checked before that file is rewritten, and the trace contains no real upgrade. Other tests may supply partial evidence. This rule is local to the comparison requested here.

## Formal check

We enumerated every nonempty subset of four observations against every nonempty subset of four incorrect results. An assertion fails when one of the observed fields is wrong. Among 225 combinations, the sets checking one, two or three fields accepted 28, 18 and 4 incorrect outcomes respectively. Checking all four rejected all 15 incorrect outcomes in this abstraction. This is a finite comparison of public results. It cannot detect an identical-byte rewrite, a transient write undone before inspection, or effects outside the two workflows.

We then rebuilt the actual CLI at `0fdcb4d7f` in a temporary directory. The [probe](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/requirement_probe.py) independently altered each file's report or contents and checked which assertion failed. It also graded the same examples against the original preview, pin and edit variants. All 60 clean examples passed. The four new single-field variants matched the model on every example. The implementation runs used single faults, while the abstract check included combinations.

| Assertions checked | Examples | Detected all three original faults | Checked the entire requested comparison |
| -----------------: | -------: | ---------------------------------: | --------------------------------------: |
|                  1 |       16 |                                  0 |                                       0 |
|                  2 |       24 |                                  4 |                                       0 |
|                  3 |       16 |                                  8 |                                       0 |
|                  4 |        4 |                                  4 |                                       4 |

The four setups swap which workflow is stale and whether the edited workflow carries an old or current release pin. The 60 tests are generated combinations, so the fraction of incomplete high scores is not an estimate of agent behavior.

## Widening the search exposed a second gap

With two previews, each uses both files and at least one assertion. The first starts with stale A and edited B. The second sets up edited A and stale B. We used old pins for both edits, one fixed assertion order, and the fixture's maximum of 12 commands. Each setup costs two writes plus one preview. Each assertion costs one step. We retained every history in that fragment.

| Maximum commands | Histories | Detected all four single-field faults | Checked all four fields at one preview |
| ---------------: | --------: | ------------------------------------: | -------------------------------------: |
|                8 |        16 |                                     0 |                                      0 |
|                9 |        64 |                                     0 |                                      0 |
|               10 |       132 |                                    14 |                                      0 |
|               11 |       188 |                                    46 |                                      8 |
|               12 |       216 |                                    70 |                                     20 |

Ten steps suffice to hide the problem. This example caught all three old faults and all four new single-field faults.

```text
put A old; put B edited; preview; updated A; unchanged B
put A edited; put B old; preview; expect A edited; expect B old
```

The two lines are one sequence. Join them with a semicolon. A separate injected fault applied the upgrade during preview only when A needed refreshing. The first preview really changed A in the disposable project, and the second setup overwrote the evidence. The sequence passed. A control that inspected both files directly after the first preview failed. This reproduces a weakness in scoring. The faulty behavior was injected, so it is not evidence of a production CLI bug.

## Frozen proposals and limits

The probe replayed all [108 saved reviews](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/selective.json.gz) against their original implementations and reproduced all recorded observations. Of nine preview proposals, eight checked the whole comparison in a single preview. The ninth ran an upgrade and received no credit under the proposed rule. The new requirement check applies only to this preview brief. The other 99 reviews retain their original evaluation. No new model sessions were used.

Keep fault detections as diagnostic evidence. For a requirement claim, bind the starting state, operation and assertions to the same event. Separately track a file being rewritten before observation. The [experimental checker](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/requirement_probe.py) recognizes the clean command fragment used here. It has no general proof for arbitrary histories or alternative test interfaces.

From `experiments/harbor` with the [pinned setup](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md), run the bounded check and replay.

```sh
../../scripts/dev .venv/bin/python -m unittest shared_reasoning.test_requirement_probe
../../scripts/dev .venv/bin/python -m shared_reasoning.requirement_probe
```
