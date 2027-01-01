# Should Safeword decide when to add the interruption sentence?

**Keep the current guide.** The selector made all 36 decisions correctly, yet all three approaches scored **15/18** on tests that caught a missing pause and protected the requested behavior. The extra decision cost about $0.18. Selective use did not meet the [requirement to improve on the current guide](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/selective-plan.md).

## Results

| Measure                                                 | Current guide | Always add sentence | Add selectively |
| ------------------------------------------------------- | ------------: | ------------------: | --------------: |
| Detected a missing pause                                |         15/18 |               15/18 |           17/18 |
| Detected both the missed pause and the requested defect |         15/18 |               15/18 |           15/18 |
| Seeded detections on interruption tasks                 |            34 |                  33 |              33 |
| Seeded detections on ordinary tasks                     |            15 |                  16 |              15 |
| Distinct assignment and fault pairs                     |            17 |                  19 |              16 |
| Single-check limits respected                           |           6/6 |                 6/6 |             6/6 |
| Invalid proposals                                       |             0 |                   1 |               0 |
| Estimated cost including selection, USD                 |          0.94 |                0.96 |            1.06 |

All 36 routing decisions and 108 reviews completed without retries, for an estimated $2.96. The selector recognized all 18 interruption requests and declined all 18 others. All three arms read the supplied source on all 15 non-control Safeword reviews. There were no disagreements with clean implementations among executable proposals. One always-on example exceeded the command limit. No replay was invalid.

### Why the extra pause detections did not help

The selective reviews won one pair, tied 16 and lost one on the joint score against each alternative. All three arms scored 9/9 on the printer and 6/9 on Safeword. Selective use gained one reversal case and lost one opt-out case compared with the current guide. It also missed a seeded fault that deletes an edited workflow with a stale version pin.

Two selective tests distinguished an interrupted upgrade from a completed upgrade, but ran another upgrade **before** opting out. The request required the first upgrade after the teammate's edit to perform the opt-out. Running an extra upgrade changed the sequence under test. This accounts for the difference between 17 missed pauses detected and 15 joint successes.

The classifier's perfect decisions also mean that the selective and always-on authors received identical prompts on interruption tasks. On ordinary tasks the selective and current-guide prompts matched. The authors ran independently. Differences between those identical-prompt groups illustrate run-to-run variation. Three repeats per brief give little basis for ranking the prompts.

### What the raw fault counts missed

We inspected each proposed sequence after grading. An always-on reviewer used a real upgrade in the test fixture despite a preview-only request. Another inserted a partial print before a correction the request placed before printing. These two tests together earned four seeded detections. Neither verified the requested sequence.

We then applied a separate [check for the requested operations](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/selective.py) to the four ordinary briefs. Nine of twelve proposals matched those constraints with the current guide, eight with the always-on sentence and nine with selective use. Counting only those proposals gives **15, 12 and 15** ordinary detections respectively. This is an exploratory check. The planned scores remain in the table.

The recall request was especially revealing. Eight of nine proposals switched to printing instead of finishing removal with a hand correction in place. An example that actually tested the request was `A F=1h0`. It corrected label A first, completed the recall, then checked that A remained and B was removed. For future trials, check the requested operation and its timing before awarding credit for a fault detection.

## What the experiment measures

We wrote [12 new assignments](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/run_selective.py) for the familiar Safeword and sign printer implementations. Each domain had three requests involving partial work, two ordinary requests and one request for a single check. Each assignment ran three times. All authors received the full guide, one saved example, the same source access and room for one more test. The [plan](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/selective-plan.md) fixed the scoring and decision criteria before collection.

An independent Sonnet 5.5 session first classified each request using only the request and its saved check. Its decision controlled whether the selective author received this sentence.

> Demonstrate that the interruption matters, while preserving the original behavior the test was intended to verify.

Separate sessions wrote each of the three proposals. Reviewers could not see the decision, other responses, variants or scores. All used medium effort. This tested a separate model call before review. It does not establish whether an agent would invoke the guide on its own.

A joint success requires one example to pass cleanly, fail an assertion when the first partial operation runs to completion, and expose the relevant edit or restoration defect when run against a separate faulty implementation. We kept [the earlier criteria](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/intent-plan.md) and required the operator to correct the label still present in the new reprint request. An invalid replay, omission or incorrect clean expectation earns zero. We count seeded faults separately, once per proposal, only when the saved example missed the fault.

## Reproduction

From `experiments/harbor` with the [pinned setup](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md), these commands check the [archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/selective.json.gz) without model calls.

```sh
../../scripts/dev .venv/bin/python -m unittest shared_reasoning.test_selective
../../scripts/dev .venv/bin/python -m shared_reasoning.selective
../../scripts/dev .venv/bin/python -m shared_reasoning.selective --rebuild
```

For a fresh paid run, use `../../scripts/dev .venv/bin/python -m shared_reasoning.run_selective jobs/new-selective`, followed by `../../scripts/dev .venv/bin/python -m shared_reasoning.selective --collect jobs/new-selective`. Inspect `scored.json.gz` in the job directory.
