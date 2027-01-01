# Can a repair preserve the selected cases?

**Adopt the repair section inside [scope discovery](../../../../packages/cli/templates/skills/scope-discovery/SKILL.md#freeze-the-cases-before-repairing-them).** All 27 repairs ran and passed on clean implementations. Across 24 sessions the authors left all 78 runnable entries byte-for-byte unchanged, including the intentionally wrong sandwich price. Every previously detected fault stayed detected.

[Decision criteria](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scope_transfer/repair/plan.md) · [Tested guidance](candidate.md#freeze-the-cases-before-repairing-them) · [New exercises](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scope_transfer/repair/fixture.py) · [Recorded attempts](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scope_transfer/repair/evidence.json.gz)

The comparison holds case selection fixed. The candidate appends a short repair section to the [original standalone guide](../../reconcile_bench/scope/standalone/README.md). It leaves the original discovery instructions intact. Neither of the two earlier experimental rewrites is part of this candidate.

We took every suite with an invalid example on clean code from the standalone and rule-mapping Safeword archives and the original guide's laundry run. An independent evaluator supplied three new exercises. The guide was frozen before inspecting those exercises. One included a runnable but wrong price expectation as a control. Agents received only the public task, the complete saved suite, positions rejected by validation, the guide and, for the new exercises, the intended purpose of the rejected test.

The experiment measures repair given validator feedback. It does not measure whether an agent notices an invalid test unaided, whether the skill activates automatically or whether reading the extra section changes the original choice of cases.

## What the changes exposed

Eight affected suites contained nine invalid and 26 runnable examples. We ran three fresh sessions per suite. Each row below shows the additional faults detected in every repeat, counted once per suite. The remaining 43 archived suites needed no repairs.

| Frozen suite            | Invalid examples | What changed                                              | New fault detected                       |
| ----------------------- | ---------------: | --------------------------------------------------------- | ---------------------------------------- |
| Safeword opt-out        |                1 | Removed an early assertion before the interrupted removal | Retry skips the remaining workflow       |
| Safeword upgrade        |                1 | Shortened the setup or dropped a duplicate check          | None                                     |
| Safeword first creation |                1 | Dropped an assertion before the first operation           | Missing principles template              |
| Safeword retry          |                1 | Kept the edit and retry, shortened the final checks       | None                                     |
| Dryer                   |                2 | Shortened countdown sequences                             | Bonus lost on resume                     |
| Bicycle hire            |                1 | Corrected the minute suffix                               | Extra charge exactly at a block boundary |
| Sandwich                |                1 | Sorted the topping names                                  | Omitted pair discount                    |
| Bread                   |                1 | Reduced the fraction without changing its value           | Quantity capped at one batch             |

The repairs preserved the core actions and main observations in at least two of three attempts per case. They sometimes dropped secondary observations. For example, one dryer repair removed a paused tick. Two others preserved the tick and the resume. A different runnable example continued to detect countdown while paused in all three attempts. Preserving the suite's measured fault coverage does not prove equivalence for unmeasured faults.

The price control still expected nine dollars for an eight-dollar sandwich. It ran and failed as intended. The pre-existing Safeword disagreement also remained. The repair pass added no clean failures. All 24 Sonnet 5.5 sessions finished without retries at medium effort, with an estimated total cost of $0.27. Offline replay reproduced 1,474 executions across original and revised suites.

## Reproduce the paired check

From `experiments/harbor`, use the [pinned reconciliation prerequisites](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md). The offline command rebuilds the isolated Safeword engines and replays every original and repaired suite. It checks the archived observations, prompt hashes, changed positions, assignments and outcomes without model calls.

```sh
export PYTHONPATH=$PWD
../../scripts/dev .venv/bin/python -m scope_transfer.repair.run
```

For a fresh comparison use the same [image and author setup](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scope_transfer/RUN.md). The Harbor command launches 24 paid sessions. Keep the raw logs in the ignored jobs directory.

```sh
mkdir -p jobs
job=$(mktemp -d "$PWD/jobs/scope-repair.XXXXXXXX")
.venv/bin/python -m scope_transfer.repair.run --prepare "$job"
.venv/bin/harbor run -p "$job/tasks" -a scope_transfer.repair.run:RepairAuthor \
  -n 5 --max-retries 0 --jobs-dir "$job" --job-name measured -q
../../scripts/dev .venv/bin/python -m scope_transfer.repair.run \
  --collect "$job" --out "$job/evidence.json.gz"
```

The Harbor reward checks that the response changed exactly the rejected positions. Offline replay separately checks validity, clean disagreements and fault detection. Inspect the changes for preserved intent as a separate judgment. A green parser result alone cannot establish that the test still asks the same question.
