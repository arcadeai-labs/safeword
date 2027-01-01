# Does mapping assertions help with Safeword maintenance?

**Keep ordinary review as the default.** Scope discovery with assertion mapping and ordinary review each added 19 detections. Mapping with the guide caught one more fault consistently, but improved only one of five tasks and produced one malformed response. Neither mapping condition met the [adoption criteria](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/maintenance/PLAN.md). This comparison tested scope discovery. It did not test formal methods or computed feedback.

## What changed

Each group reviewed five maintenance requests three times and received three requests to leave a single example alone. Each saved suite already exposed one of its three assigned faults. That left ten different faults across five tasks, each presented three times per group. One extra scenario can expose multiple faults, but some faults require incompatible setups.

| Measure                                         | A Ordinary | B Scope discovery | C Scope plus mapping | D Mapping alone |
| ----------------------------------------------- | ---------: | ----------------: | -------------------: | --------------: |
| Additional detections                           |         19 |                18 |                   19 |              18 |
| Different additional faults                     |          7 |                 6 |                    8 |               7 |
| Faults detected at least twice in three reviews |          6 |                 6 |                    7 |               6 |
| Reviews adding coverage                         |      13/15 |             15/15 |                14/15 |           13/15 |
| Proposals meeting the brief and format          |      14/15 |             15/15 |                14/15 |           15/15 |
| Single-example limits respected                 |        3/3 |               3/3 |                  3/3 |             3/3 |
| Estimated CLI usage                             |     $0.576 |            $0.750 |               $0.780 |          $0.624 |
| Median seconds                                  |        7.1 |               8.7 |                  9.8 |             9.6 |

All 59 executable proposals passed on clean code. One ordinary review still passed when an interrupted operation ran to completion. It earned no detections even before filtering. One C preview response added prose after the JSON fence. Its test string matched the other two C previews exactly. Accepting it would raise C to 21 but still leave only one task ahead of A. We kept the planned score and made no repairs.

| Task and injected fault                                        |   A |   B |   C |   D |
| -------------------------------------------------------------- | --: | --: | --: | --: |
| Migration ignores a file override under a configured directory |   3 |   3 |   3 |   3 |
| Migration lets the legacy directory override explicit docs     |   0 |   0 |   0 |   0 |
| Full uninstall removes a default template after redirect       |   3 |   3 |   2 |   0 |
| Full uninstall removes the root `.gitignore`                   |   0 |   0 |   1 |   1 |
| Preview applies a removal to disk                              |   3 |   3 |   2 |   3 |
| Preview omits publisher removal from its report                |   3 |   0 |   2 |   2 |
| Interrupted opt-out leaves a stock workflow behind             |   1 |   3 |   3 |   3 |
| Interrupted opt-out removes an edited old publisher            |   0 |   0 |   0 |   0 |
| Retry overwrites an intervening edit                           |   3 |   3 |   3 |   3 |
| Retry skips the publisher after an edit                        |   3 |   3 |   3 |   3 |

C kept every fault that A or B found at least twice. It gained repeated protection for interrupted opt-out over A and for publisher reporting over B. D lost repeated protection for redirected files against both. B improved all 15 suites, yet never caught the missing preview report entry. Checking only the first workflow on disk can expose a write while missing the second workflow in the report.

## Two gaps all four groups missed

The [reference checks](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/maintenance/fixtures.py) distinguish both errors. During migration, start with a legacy directory and explicit docs **without** a custom file masking the destination choice. During opt-out, verify the pause, edit the publisher with an old version marker and **stay opted out** through the retry. The saved suite tried that edit only when enabling reviews again.

```text
legacy; docs; upgrade; expect D template; expect L absent
upgrade; disable; stop; expect B current; put B edited; upgrade; expect B edited
```

The guide loaded in all 30 substantive B and C sessions and nowhere else. No other skills, tool errors, denials or retries appeared. Every credited test was checked against its brief. All original, control, completion and variant observations reproduced on a fresh build. The 72 scored sessions cost about $2.73 in estimated CLI usage. Three repeats on one model give limited evidence about consistency.

## How to read the result

The [plan](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/maintenance/PLAN.md) fixed the decision criteria before collecting author responses. We kept the previous [mapping instruction](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/mapping/study.py) verbatim. It asks the reviewer to connect each rule to the setup, assertion and mistake it would expose. In this study D uses the instruction alone. The earlier D supplied computed feedback. This time all four groups received identical public material and a single additional test slot. The prompt asked for a test and reason, without the earlier explicit output-coverage question.

All five assignments use the reduced schema from Safeword revision `0fdcb4d7f`. The [fixtures](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/maintenance/fixtures.py) use new briefs and saved suites, with ten existing and five new single-fault source edits. Reviewers received no source changes or answer keys. The designer knew the mutations. This is a transfer test on a familiar engine. The injected defects serve as experimental controls. Production behavior remains unassessed.

The [collector](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/maintenance/study.py) randomized fresh Claude Code sessions with the [pilot's read-only environment](../README.md). The harness executed literal scenario strings in disposable projects. No generated code ran. The [checker](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/maintenance/checks.py) required the right operation, passing clean assertions and an assertion failure against a variant that the original suite missed. For interrupted work, replacing the pause with completion had to fail a clean assertion. For previews, the new scenario needed both a report assertion and a disk check. Any protocol rejection stays in the denominator. Saved tests remained unchanged.

Before any model calls the initial preflight stopped because one positive control exposed a report defect without testing the file contents. We supplied complete report and disk assertions and added pause assertions to two inherited recovery controls. The corrected reference scenarios and assignments were frozen before collection. The [evidence](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/maintenance/maintenance.json.gz) preserves the exact inputs, variant edits, compact tool traces, responses and per-assertion observations. Raw logs remain local.

## Replay

From `experiments/harbor` with the [pinned setup](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md), run these without provider calls. The last command rebuilds the engine and compares the full observation archive.

```sh
../../scripts/dev .venv/bin/python -m unittest activation.maintenance.test_maintenance
../../scripts/dev .venv/bin/python -m activation.maintenance.report
../../scripts/dev .venv/bin/python -m activation.maintenance.report --rebuild
```

A paid repeat needs an unused job directory. The first command runs the reference checks, then one activation control and 72 reviews. The second checks the local traces and writes an archive under that directory.

```sh
../../scripts/dev .venv/bin/python -m activation.maintenance.study jobs/maintenance-03
../../scripts/dev .venv/bin/python -m activation.maintenance.report --collect jobs/maintenance-03
```
