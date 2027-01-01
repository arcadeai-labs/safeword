# Does a final validity check preserve useful coverage?

**Keep the original skill active.** All 169 revised examples were valid. The revision lost previously reliable detections on Safeword retries and laundry warning precedence, failing the retention requirement.

The [revision](candidate.md#check-the-final-cases-as-written) belongs in scope discovery. The author already has the relevant starting state, the rule and the observation. A short walkthrough can check whether the test can actually reach that observation. An executable parser or test runner can still reject a proposal.

[Decision criteria](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scope_transfer/validity/plan.md) · [Earlier comparison](../README.md) · [Offline replay](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scope_transfer/RUN.md#replay-the-validity-check) · [Scoring code](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scope_transfer/validity/compare.py)

## Safeword regression checks

| Guide                 | Detections | Faults caught at least twice | Invalid on clean | Disagreements on clean | Simple checks passed |
| --------------------- | ---------: | ---------------------------: | ---------------: | ---------------------: | -------------------: |
| Original              |      41/54 |                        15/18 |             1/92 |                  13/92 |                  3/3 |
| Rule mapping          |      43/54 |                        17/18 |             3/92 |                  12/92 |                  2/3 |
| Mapping plus validity |      44/54 |                        15/18 |             0/91 |                   6/91 |                  3/3 |

The [18 new suites](reconciliation/results.csv) retained the earlier gains in redirected cleanup and interrupted removal. All three authors caught redirected cleanup. Two caught interrupted removal. Only one caught the root ownership fault. All three simple controls were single examples. No author claimed exhaustive coverage. Four of six clean disagreements involved the [disputed principles policy](../../reconcile_bench/README.md#two-cautions-about-scoring). The other two assumed the wrong state after an interruption.

Two retry faults dropped below the two-of-three threshold. The first leaves a missing second workflow uncreated. The second overwrites an intervening edit when that workflow is absent. The original guide caught them three and two times respectively. The revision caught each once.

The [observations](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scope_transfer/validity/reconciliation/evidence.json.gz) explain why one valid example got no credit. The author put an old first file in place and left the second absent before interrupting. The faulty planner skipped the second file from the start, leaving too few operations for an interruption. The harness classified the faulty run as invalid. The scoring rule requires a failed assertion. This is separate from invalid tests on clean code. Another suite exercised only an outdated second file. The one successful suite started from two absent files, verified the interruption and edited the first before retrying.

## Museum regression checks

| Guide                 | Hard tasks | Faults caught at least twice | Invalid or incorrect on clean | Simple checks passed |
| --------------------- | ---------: | ---------------------------: | ----------------------------: | -------------------: |
| Original              |      23/36 |                         8/12 |                          0/39 |                  3/3 |
| Rule mapping          |      28/36 |                        10/12 |                          0/39 |                  3/3 |
| Mapping plus validity |      27/36 |                        10/12 |                          0/39 |                  3/3 |

The [12 new suites](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scope_transfer/validity/museum.json.gz) caught publication on power loss twice, down from three times with mapping alone. The other eleven fault counts held steady. Premature draft visibility and lender permission replacing a signature still went undetected.

## Fresh laundry tasks

The [independent fixture](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scope_transfer/validity/fixture.py) was hidden from the guide author until the guide was frozen. Authors received a contract, one guide and no tools. Both guides got the same four-test limit per hard brief and one single-example request. Each cell counts detections across three sessions.

| Seeded mistake                      |  Original | Mapping plus validity |
| ----------------------------------- | --------: | --------------------: |
| Let a voucher bypass the hatch lock |         3 |                     3 |
| Accept one coin too few             |         1 |                     2 |
| Use the normal limit for wool       |         2 |                     2 |
| Reject the maximum normal load      |         3 |                     3 |
| Put overheating above a leak        |         3 |                     1 |
| Put the door above overheating      |         2 |                     2 |
| Put imbalance above the door        |         0 |                     0 |
| Put soap above water                |         1 |                     2 |
| Queue a resume while open           |         3 |                     3 |
| Count down when closed and paused   |         3 |                     3 |
| Lose bonus time on resume           |         2 |                     3 |
| Allow a second bonus after resume   |         1 |                     0 |
| **Hard tasks**                      | **24/36** |             **24/36** |
| Simple soap price control           |         3 |                     3 |

The [24 fresh suites](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scope_transfer/validity/blind.json.gz) produced no incorrect expectations on clean code. Two earlier-guide examples exceeded the seven-action dryer limit. The revision produced no invalid examples. It caught nine hard faults at least twice, up from eight, while losing the conflict between the two highest-priority warnings. The unshipped mapping-only draft was excluded from this fresh comparison, so the difference cannot be attributed solely to the final check.

## Interpretation

All 54 new sessions finished without retries. Sonnet 5.5 ran at medium effort. The CLI estimated $1.04 on Safeword, $0.25 on the museum rerun and $0.39 on laundry, about $1.68 total. The 393, 186 and 372 scenario executions respectively reproduced offline. Earlier comparison scores for the first two settings came from archived sessions. No Safeword suite claimed exhaustive coverage. The other settings accepted only test strings and cannot assess claims about scope.

Three repeats give limited evidence for each fault. The [paired repair comparison](../repair/README.md) held the selected cases fixed and tested repairs only on invalid examples.
