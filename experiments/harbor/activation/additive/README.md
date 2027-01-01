# Does adding one regression test justify a guided second review?

**Keep the original tests and leave the extra review optional.** Guided review added two detections to the original 26. Ordinary review added one. The only difference was a valid recovery check on a suite that already had an unrelated failing assertion. A separate guided proposal failed against clean code. Neither approach brought an additional engineering fault to two detections in three attempts.

The [four-way mapping trial](../mapping/README.md) then compared ordinary review, scope discovery, assertion mapping and computed feedback. No treatment met the adoption criteria.

## Main result

The [plan](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/additive/PLAN.md) compared the same 12 automatic suites from the [previous experiment](../execution/README.md) in pairs. Nine suites covered installation paths, recovery and credit arithmetic. Three asked for exactly one smoke test. Each reviewer could add at most one test, with no edits to existing tests. The 42 opportunities are 14 seeded defects across three attempts. Counts are repeated detections, not unique bugs.

| Measure                                    | Original | Ordinary second review | Guided second review |
| ------------------------------------------ | -------: | ---------------------: | -------------------: |
| Substantive detections                     |    26/42 |                  27/42 |                28/42 |
| Distinct seeded defects detected           |    10/14 |                  10/14 |                11/14 |
| Detected at least twice                    |    10/14 |                  10/14 |                10/14 |
| Suites improved                            |        — |                    1/9 |                  2/9 |
| Gains on suites originally passing cleanly |        — |                      1 |                    1 |
| Additions failing on clean code            |        — |                      0 |                    1 |
| Single-example limits respected            |      3/3 |                    3/3 |                  3/3 |
| Extra estimated CLI usage                  |        — |                 $0.371 |               $0.544 |
| Median additional seconds per session      |        — |                   6.66 |                 9.34 |

No original detections were lost. The two approaches tied on eight of nine substantive suites. Both caught the missing half-cent rounding direction on the same input, bringing that fault from two to three catches. The original credit suites already caught 14 of 15 available opportunities.

Only guided review caught a retry overwriting a teammate's change while the second workflow was still missing. This test passed against the pinned implementation, failed against the seeded overwrite defect and detected a missing pause when we substituted an uninterrupted upgrade.

```text
put A old; enable; stop; updated A; unchanged B; expect B absent; put A changed; upgrade; expect A changed; expect B current; created B; unchanged A
```

The suite receiving that check already expected an upgrade to create a team-owned redirected file. It remained unresolved. On a different suite a guided proposal made the same incorrect assumption. The fixture left the file absent. The recovery brief described the redirect command but gave less ownership detail than the placement brief. We recorded the disagreement and excluded that addition. The extra detection counts as evidence from one valid test, not a newly passing suite.

## Where the reviewers went off task

All three guided placement proposals exercised interrupted workflow installation. Two ordinary proposals also tested unrelated workflows. All five passed cleanly without exercising the requested placement rule. In a separate [six-session diagnostic](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/additive/focus.json) we asked both reviewers to isolate a file placement rule. All six proposals addressed placement and passed cleanly. None caught another assigned fault. The reminder cost about $0.22 and was chosen after seeing the initial proposals. We kept it out of the main scores.

Neither approach detected the interaction between a directory setting and a file override, the deletion of a stock-looking repository ignore file or the second removal skipped after interruption. A useful next experiment would show the reviewer which policy conditions each existing assertion distinguishes, then ask for one uncovered combination. Use new assignments to test transfer.

## Calibration and limits

On nine earlier museum suites, ordinary review moved 25/36 to 27/36 and guided review reached 29/36. Both added two detections of a move taking priority over a temporary placement. Guided review alone twice exposed lender permission being accepted in place of a curator signature. All proposals ran cleanly. The extra estimated costs were $0.286 and $0.480 with median times of 8.02 and 10.09 seconds. These calibration cases are separate from the engineering decision.

The [collector](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/additive/trial.py) shuffled 42 independent Claude Code sessions with the same skill catalogue and review budget. Guided sessions explicitly requested the same skills as the earlier task mapping. All 18 substantive guided sessions loaded the intended skills. None of the 18 ordinary reviews called either skill. All six controls abstained. Every session completed without a retry, tool failure or permission denial. The planned sessions cost about $1.68, excluding the registration control and later diagnostic.

The [archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/additive/additive.json.gz) contains compact traces, responses, observations and hashes linking the original suites and frozen inputs. We reran the original cases and new additions against disposable builds from Safeword revision `0fdcb4d7f`, plus the credit and museum simulators. The [scorer](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/additive/report.py) credits only a cleanly passing new assertion that fails on an assigned variant the suite missed. The generated tests are data for the harness. No production code changed. These are known fixtures and three repeats per task, so a single gain cannot establish general benefit.

## Replay

From `experiments/harbor` with the [pinned setup](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md), run these checks without model calls. The last command rebuilds Safeword and checks the original tests, additions and diagnostic against the stored evidence.

```sh
../../scripts/dev .venv/bin/python -m unittest activation.additive.test_additive
../../scripts/dev .venv/bin/python -m activation.additive.report
../../scripts/dev .venv/bin/python -m activation.additive.report --rebuild
```

For a new paid comparison with fresh job directories, collect and grade the planned block separately from the diagnostic. The trial calls the provider for one registration control and 42 reviews. The diagnostic adds six calls.

```sh
../../scripts/dev .venv/bin/python -m activation.additive.trial jobs/additive-02
../../scripts/dev .venv/bin/python -m activation.additive.report --collect jobs/additive-02
../../scripts/dev .venv/bin/python -m activation.additive.focus jobs/focus-02
../../scripts/dev .venv/bin/python -m activation.additive.report --focus jobs/focus-02
```
