# Does the handbook improve executable regression tests?

**Keep the shipped guidance unchanged.** Automatic discovery, the current handbook and explicit skill requests each caught 26 of 42 fault opportunities on fresh requests. The handbook produced zero spontaneous invocations and three suites with invalid or incorrect checks, compared with one under automatic discovery. Explicit invocation worked on command but traded coverage of one recovery path for another.

Test a separate second pass on an existing suite next. Keep the original cases, ask for one consequential interaction they miss and execute the proposed addition. Compare equal budgets with and without skill guidance. Require a repeated gain without losing a protected case or introducing a clean failure before expanding to the larger trial.

The [additive review follow-up](../additive/README.md) preserved every original detection. Guided review added two detections and ordinary review added one. Both gained one on originally passing suites.

## Fresh comparison

Each column covers twelve fresh Claude Code sessions, three per assignment. The substantive denominator is 14 hidden defects times three attempts. Each defect can score only once per attempt. Routine checks are separate. See the [plan](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/execution/PLAN.md), [fresh protocol](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/execution/FRESH.md), [prompts and controls](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/execution/fresh.py) and [evidence](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/execution/execution.json.gz).

| Measure                                     | Automatic |  Handbook |  Explicit |
| ------------------------------------------- | --------: | --------: | --------: |
| Exact skill set on substantive tasks        |       0/9 |       0/9 |       9/9 |
| Scope discovery when requested by rubric    |       0/6 |       0/6 |       6/6 |
| Formal methods when requested by rubric     |       0/6 |       0/6 |       6/6 |
| Unnecessary calls on routine work           |       0/3 |       0/3 |       0/3 |
| File placement detections                   |      8/15 |      6/15 |      7/15 |
| Recovery detections                         |      4/12 |      5/12 |      4/12 |
| Arithmetic detections                       |     14/15 |     15/15 |     15/15 |
| **Substantive detections**                  | **26/42** | **26/42** | **26/42** |
| Detections in entirely passing suites       |     26/42 |     23/42 |     25/42 |
| Single-check control caught creation defect |       3/3 |       2/3 |       3/3 |
| Invalid checks among 42 submitted           |         0 |         2 |         1 |
| Disagreements on clean code                 |         1 |         1 |         0 |
| Median session seconds                      |       9.1 |       8.6 |      11.3 |
| Estimated CLI usage                         |    $0.405 |    $0.419 |    $0.585 |

### Which faults changed?

| Seeded mistake                                         | Automatic | Handbook | Explicit |
| ------------------------------------------------------ | --------: | -------: | -------: |
| Prefer legacy to modern when both exist                |         3 |        3 |        3 |
| Ignore file override under a directory setting         |         0 |        0 |        0 |
| Remove the redirected stock copy during full uninstall |         3 |        3 |        3 |
| Remove customized principles during cleanup            |         2 |        0 |        1 |
| Treat the repository ignore file as managed            |         0 |        0 |        0 |
| Leave an outdated second workflow on retry             |         2 |        1 |        0 |
| Overwrite an intervening edit with a missing sibling   |         0 |        2 |        2 |
| Leave the second workflow after resumed removal        |         0 |        0 |        0 |
| Fail to restore a workflow on reversal                 |         2 |        2 |        2 |
| Round every tie up                                     |         3 |        3 |        3 |
| Round every tie down                                   |         2 |        3 |        3 |
| Add bonus before rounding                              |         3 |        3 |        3 |
| Apply cap before bonus                                 |         3 |        3 |        3 |
| Award bonus on zero purchase                           |         3 |        3 |        3 |

The handbook and explicit conditions gained intervening edits and lost both stale-workflow and custom-cleanup protection at the two-of-three threshold. The handbook group made those gains without calling either skill. Three attempts cannot attribute differences to a particular instruction. All credited recovery detections also failed an assertion in the same test when the partial upgrade was replaced with completion. That shows sensitivity to interruption, without establishing full recovery coverage.

Three faults escaped all nine attempts on their respective tasks. In a separate feasibility check, reference suites detected all 14 faults within the submitted budgets. For example, one test can cover two placement faults by checking both the missing default immediately after a redirected upgrade and the survival of a stock copy later placed at that default before full uninstall.

```text
docs; redirect; upgrade; expect D absent; put D template; full; expect D template
```

Both the automatic and handbook groups incorrectly expected the team-owned redirected path X to be populated on retry. The recovery note defined the redirect command but did not explain its ownership consequence as clearly as the placement note. Treat these as disagreements with the pinned fixture. The handbook group also wrote one 13-step scenario against a 12-step limit and used a literal path instead of the required P token on a routine check. One explicit recovery case requested an interruption after all work had completed. We preserved the original proposals.

## Calibration

Before the comparison, 18 separate sessions generated 72 tests for [existing museum fixtures](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scope_transfer/fixture.py). Every test passed cleanly. Explicit use improved two faults across the planned threshold. The effect did not carry over to the fresh aggregate score. The calibration baseline omitted the target skills. The fresh baseline made them available.

| Seeded mistake                          |    Absent |  Explicit |
| --------------------------------------- | --------: | --------: |
| Accept permission as signature          |         0 |         1 |
| Ignore a shell                          |         3 |         2 |
| Allow an unauthorized loan              |         3 |         3 |
| Override a red tag                      |         3 |         3 |
| Prefer temporary placement over a move  |         1 |         3 |
| Drop closing day                        |         3 |         3 |
| Apply yesterday's move                  |         3 |         3 |
| Fall back on closure                    |         3 |         3 |
| Show a private draft                    |         1 |         0 |
| Publish on power loss                   |         2 |         3 |
| Lose the other steward's existing draft |         0 |         2 |
| Accept a stale save by text             |         3 |         3 |
| **Total**                               | **25/36** | **29/36** |
| Median seconds                          |      10.9 |      14.7 |
| Estimated CLI usage                     |    $0.329 |    $0.565 |

## Evidence and limits

The [collector](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/execution/study.py) reused the [pilot](../README.md) read-only environment, Claude Code 2.1.337 and Sonnet 5.5 at medium effort. It added the complete [Claude plugin handbook](../../../../plugin/resources/SAFEWORD.md) to the default system prompt in one condition using the [Claude CLI option](https://code.claude.com/docs/en/cli-reference). A separate control retrieved the actual missing-cases instruction. Every author read the note. None directly read a skill file or invoked a different skill. There were no model retries, permission denials, failed tools, malformed answers or missing sessions. All 54 scored sessions cost about $2.30 in estimated CLI usage, excluding controls.

We scored outcomes separately from calls, consistent with [Anthropic's agent evaluation guidance](https://www.anthropic.com/research/demystifying-evals-for-ai-agents). The [verifier](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/execution/score.py) accepts only literal tests. It runs real Safeword reconciliation from revision `0fdcb4d7f` in disposable projects with a reduced schema and known seeded faults. The arithmetic reference was checked against a second calculation over all 402 supported inputs. The museum and credit tasks are simulations. None of these injected failures establishes a live product bug.

Cases and rubrics were recorded before their respective blocks. The scoring adapter was implemented during collection, using existing fixture graders and the recorded rules. We reviewed the clean disagreements and replayed the saved observations against a fresh build. These were new task descriptions on known reconciliation fault families, plus a new credit fixture. Only the agent was blind to the faults. This tests a restricted JSON response workflow with supplied instructions. It does not test an enrolled project's hooks, interactive editing, an installed Codex session or every way to deliver a handbook.

## Replay

From `experiments/harbor` with the [pinned setup](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md), replay the archive without provider calls. The last command rebuilds the engine and reruns every real scenario, including completion replays.

```sh
../../scripts/dev .venv/bin/python -m unittest activation.execution.test_execution
../../scripts/dev .venv/bin/python -m activation.execution.score
../../scripts/dev .venv/bin/python -m activation.execution.score --rebuild
```

For a new paid comparison use a new parent under ignored jobs, run the calibration and review it before starting the fresh comparison. Each block freezes its inputs. The final command creates the archive inside the new parent. Raw logs stay local.

```sh
mkdir jobs/repeat
../../scripts/dev .venv/bin/python -m activation.execution.study cal jobs/repeat/act-cal
../../scripts/dev .venv/bin/python -m activation.execution.study fresh jobs/repeat/act-fresh
../../scripts/dev .venv/bin/python -m activation.execution.score --collect jobs/repeat
```
