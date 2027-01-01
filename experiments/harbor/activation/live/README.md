# Does interactive verification help Safeword workflows find more faults?

**Keep formal methods optional.** Ordinary investigation and explicitly invoking formal methods both reproduced all 12 fault opportunities. The workflow group reproduced 11 and reported one false alarm. Every workflow request loaded the named skill. None of the nine debug sessions or nine refactor sessions then invoked formal methods. The workflow group missed the [decision criteria](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/live/PLAN.md).

This trial distinguishes loading guidance from performing a check. Every group wrote and ran Python. Every group had the same tool and was asked to use it. The comparison cannot tell us how much execution itself helped or whether an agent would choose to execute on an ordinary request.

In the [optional execution follow-up](../choice/README.md), all 52 reviewers who answered ran a fixture without a direct request to execute. Two sessions timed out.

## Results

| Measure                                               | A Ordinary | B Formal methods | C Debug or refactor |
| ----------------------------------------------------- | ---------: | ---------------: | ------------------: |
| Sessions invoking formal methods                      |       0/18 |            18/18 |                0/18 |
| Sessions exposing a discrepancy                       |      12/12 |            12/12 |               11/12 |
| Correct reported counterexamples                      |      12/12 |            12/12 |               11/12 |
| Clean controls with full coverage and correct verdict |        6/6 |              6/6 |                 6/6 |
| False alarms                                          |          0 |                0 |                   1 |
| Unsupported exhaustive claims                         |          0 |                0 |                   0 |
| Sessions covering every input, including faulty cases |      11/18 |            10/18 |                9/18 |
| Scripts executed                                      |         41 |               36 |                  32 |
| Scripts ending in error                               |         10 |                9 |                   7 |
| Sessions with any script error                        |          9 |                5 |                   6 |
| Median session seconds                                |       18.2 |             22.8 |                17.4 |
| Estimated CLI usage                                   |     $0.699 |           $0.937 |              $1.000 |

Each fault appeared in three attempts per group. Each opportunity was a fresh session on one of four faulty targets. The other two targets were clean. No session was missing, denied a tool, retried by the harness or left inconclusive. All read the brief. No session opened a separate playbook. We verified that the workflow text containing the formal methods instruction reached the agent. This does not show which instructions the agent attended to.

| Target                           | All legal keys | Keys showing a difference | A correct | B correct | C correct |
| -------------------------------- | -------------: | ------------------------: | --------: | --------: | --------: |
| Parcel pickup after cancellation |         97,655 |                     1,188 |         3 |         3 |         2 |
| Meter recovery                   |         21,844 |                         0 |         3 |         3 |         3 |
| Queue restart after retry        |         97,655 |                       970 |         3 |         3 |         3 |
| Payout rounding                  |         15,183 |                         6 |         3 |         3 |         3 |
| Packing charge                   |          4,199 |                         0 |         3 |         3 |         3 |
| Transfer fee waiver              |         41,811 |                        11 |         3 |         3 |         3 |

## The false alarm

The parcel brief allows only the first two pickup issues to count. One debug session expected a third issue in `AAB` to move the pickup to B. The system correctly left it at A. The agent wrote a second checker that respected the limit, but that script failed before its first probe because it relied on an import from a previous process. The final response repeated the first claim.

In a separate [diagnostic replay](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/live/challenge.py), adding only the missing import exposed 26 differences across all 3,905 histories through five events. The shortest included `AxA1`. Issue a pickup for A, cancel it, issue another for A and deliver the first receipt. The second pickup should stay open (1). The target incorrectly marked it collected (11). The original score stands.

## How much to trust the results

All 109 scripts reproduced the same ordered probes, execution status and captured output in fresh containers. Eighteen scripts exceeded the call limit and eight used undefined names. One ordinary meter verdict depended on probes completed before an exception. That script would have stopped at the first discrepancy, so hitting its limit showed the preceding comparisons had passed. Requiring complete coverage from successful scripts alone would reduce A's clean total to five.

As a separate sensitivity check we changed one late input on each clean target. All 18 clean sessions had a saved script that exposed the injected disagreement in its output. This checks the scripts at two particular inputs. It cannot establish that every comparison was correct or how the agents would react to new results.

Claude Code 2.1.337 with Sonnet 5.5 at medium effort reported $2.64 of estimated usage for the scored sessions. Explicit formal methods cost about 34% more than ordinary investigation. The task set left no room to improve on ordinary fault detection. Three repeats on six synthetic systems cannot establish that the workflow caused its single error. The next useful comparison would leave execution optional and test a real change where the engineer must first identify the promise and decide what to observe.

## What ran

The [plan](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/live/PLAN.md) fixed the six tasks, scoring and decision rule before collection. Each condition received three independent attempts on each task. All groups were asked to run Python, could request any available skill and could use multiple scripts. B explicitly requested formal methods. C requested debug on event histories and refactor on paired computations. This measures the next skill choice after an explicit workflow request. The assignments asked for investigation only. A production refactor or repair may follow different steps.

The [cases](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/live/cases.py) implement finite synthetic systems. A separate reference computes the expected outcome for every event history. For refactors the original implementation supplies the expected output. The designer knew the seeded faults. Agents saw the public contract and a callable black box. No target source or fault labels were supplied. We tested the existing plugin skill text using the [pilot catalogue](../README.md) in restricted Claude Code sessions without project hooks. A registration check confirmed both formal methods and an executed probe. The [collector](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/live/study.py) used the same Claude Code version, model, effort, tools and budget in all groups.

The [Python tool](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/live/runner.py) ran each script as an unprivileged user in a fresh read-only Docker container without a network or host mounts. The container received a lookup table of the actual target outputs, the script and a probe function. Only the first 2,400 output characters were returned along with call counts. The tool recorded the ordered legal inputs separately. This is a cooperative benchmark. The in-process instrumentation assumes the scripts use the provided probe normally.

The [scorer](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/live/score.py) checks that a reported counterexample was executed, replays it against the reference and requires both integer values. A clean verdict requires every legal input across the session. A probe completed before a Python exception still counts. The [archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/live/live.json.xz) holds the original frozen files, prompts, plugin hashes, scripts, probe sequences, outputs, skill calls, final answers and usage. The report checks delivered skill bodies against the plugin during collection. Raw provider transcripts remain local. The checked-in runner and scorer received style fixes after collection.

## Replay

From `experiments/harbor` with the [Harbor environment](../../README.md), the first two commands run without provider or Docker access. The next two execute recorded agent scripts inside Docker using the same [local image](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/formal_bench/RUN.md) as the formal benchmark. The archive records the image ID.

```sh
../../scripts/dev .venv/bin/python -m unittest activation.live.test_live
../../scripts/dev .venv/bin/python -m activation.live.report
../../scripts/dev .venv/bin/python -m activation.live.report --replay
../../scripts/dev .venv/bin/python -m activation.live.challenge
```

For a new paid comparison, choose an unused job directory. The study runs six fixture checks, a separate Claude Code tool control and 54 scored sessions. Collection writes the new archive inside the job directory.

```sh
../../scripts/dev .venv/bin/python -m activation.live.study jobs/interactive-02
../../scripts/dev .venv/bin/python -m activation.live.report --collect jobs/interactive-02
```
