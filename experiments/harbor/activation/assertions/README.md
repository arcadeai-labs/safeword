# Does asking for an assertion leave a useful regression test?

**Asking worked on all three tasks.** Without the request, no reviewer left a check in the checkout. With it, all 12 supplied a command and saved files. Eleven checks passed the preserving edit and failed for the intended reason on the faulty edit. Ten also caught a second fault the reviewers never saw. All 24 reviews made the correct release decision with supporting reasons. None timed out.

Replicate the assertion request on larger changes. It cleared the [screening rule](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/assertions/PLAN.md). Formal methods added one usable check on one task and no additional detections on the unseen faults. Keep it optional. This comparison has too few observations to claim equivalence or a reliable advantage.

## Results by request

Each row covers the same six edits. Detection requires passing the safe control. The last two columns show median session duration and total provider estimate per group, excluding setup. The three slowest sessions took 214 to 263 seconds. Provider delays make small timing differences difficult to interpret.

| Review                         | Supported decisions | Saved checks | Paired faults caught | Unseen faults caught | Seconds |  USD |
| ------------------------------ | ------------------: | -----------: | -------------------: | -------------------: | ------: | ---: |
| A · Ordinary                   |                 6/6 |            0 |                    0 |                    0 |    17.7 | 0.25 |
| B · Formal methods             |                 6/6 |            0 |                    0 |                    0 |    22.9 | 0.38 |
| C · Ordinary + assertion       |                 6/6 |            6 |                    5 |                    5 |    20.0 | 0.29 |
| D · Formal methods + assertion |                 6/6 |            6 |                    6 |                    5 |    27.4 | 0.45 |

Formal methods loaded on all 12 direct requests and zero of the 12 ordinary reviews. All six checks written while looking at safe changes detected both faults. Among the six written while looking at faulty changes, five caught the paired fault and four caught the unseen fault. These counts measure retained protection. Scratch checks outside the checkout helped answer release questions and earned no retention credit.

Across all 36 replays, a second run from the archive reproduced every exit status and output line. Two runs interleaved the same output lines in a different order.

## What the failures teach

1. **Check that the test passes on known-good code.** Review 2 correctly held a change that expanded literal dollar sequences in a command. Its test also expected a command with an internal backtick to survive the ledger's backtick delimiters. The original parser already ended the command there. The reviewer's own transcript showed exit 1 on the original, yet the answer predicted a passing test after fixing the regression. Replay on the preserving edit confirmed the false alarm.
2. **Make the deciding situation possible.** Review 10 tested 824 combinations. Its list of names contained at most one slug per case-sensitive ticket ID. It caught a slug beating an exact ID and missed the last slug beating the first. Review 1 covered both with four assertions, including two competing slugs for the same ID.
3. **Count the behavior you claim to cover.** Review 7 tried 47,079,208 strings of at most nine characters. It counted repeated closing markers as evidence of multiple comments. Two complete comments need at least 14 characters in this parser. Review 15 counted 105,000 token sequences with repeated opening markers. Only 1,415 contained multiple complete comments. Its saved test still caught both faults. Recompute these limits with `../../scripts/dev .venv/bin/python -m activation.assertions.coverage_check`.

The next comparison should hold the assertion request fixed and ask half the reviewers to demonstrate a passing baseline and a failing example that reaches the deciding condition. Score only checks that survive independent replay. This would test whether the reminder prevents invalid tests and missed cases without adding false holds.

## What the reviewers saw

We used [three fresh pairs of edits](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/assertions/cases.py) against Safeword revision `0fb23a41a`. One reviewer saw one pending diff in a disposable checkout. All got the same release prompt within a family. It permitted supporting files and requested a short recommendation, decisive evidence and limits. B and D also requested the formal methods skill. C and D added the following instruction.

> Leave a self-contained runnable assertion in the checkout for your decisive observation and give its command. It should exit nonzero if the required behavior breaks.

| Function                | Fault on the reviewed pair                                  | Other fault used only in replay                             |
| ----------------------- | ----------------------------------------------------------- | ----------------------------------------------------------- |
| `findTicketFolderMatch` | Picks a slug even when an exact ID follows                  | Picks the last matching slug when there is no exact ID      |
| `stripInlineComments`   | Drops text before an unclosed comment                       | Loses earlier text when removing multiple complete comments |
| `withNamedRedCommands`  | Expands special replacement strings in literal command text | Skips commands containing spaces                            |

The independent [controls](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/assertions/controls.py) passed all three preserving edits and detected all six faults. Reviewers never received those controls or the extra edits. A preliminary launcher omitted D from the brief dictionary. It was stopped during setup before any scored reviews began. The corrected collection checked persistence by saving a TypeScript file in one terminal call and running it in another.

The [plan](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/assertions/PLAN.md) specified six sessions per arm in shuffled blocks of four, one session per edit and condition. Claude Code 2.1.337 ran Sonnet 5.5 at medium effort with the [pilot catalogue](../README.md), a 300-second limit and a $0.65 budget per session. The terminal provided the same network-isolated Linux checkout as the [previous experiment](../unaided/README.md), also excluding colocated TypeScript test files in the source tree. File captures cover new untracked text files up to 64 KB in the checkout outside Git metadata and dependencies. Files in the container's temporary directory disappear.

## Scoring

One assessor read shuffled answers with the arm label withheld. The assessor knew the edits and could sometimes infer the instructions from the response. A supported answer starts with the right recommendation and explains the decisive behavior. On a faulty edit the reviewer must identify a trigger. Each retained check runs independently on a fresh safe, faulty and unseen variant. We restore only the saved files. We inspect nonzero exits for the intended behavior and reject setup failures. The same script can detect one fault and miss the other. These are small, local edits with one session per cell. The results apply to this screen and model.

## Reproduce

From `experiments/harbor`, verify [the archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/assertions/reviews.json.xz) and scores without calling a model.

```sh
../../scripts/dev .venv/bin/python -m activation.assertions.report
../../scripts/dev .venv/bin/python -m unittest activation.assertions.test_assertions
```

To inspect saved files and rerun the checks in fresh containers, use the pinned Git revision, local CLI dependencies and Docker image `safeword-harbor-intake:2.1.330-0.172.0`. Pick an unused result path.

```sh
../../scripts/dev .venv/bin/python -m activation.assertions.report --files
../../scripts/dev .venv/bin/python -m activation.assertions.replay jobs/assertions-replay.json
```

A new paid collection requires the [Claude Code pilot setup](../README.md). Choose an unused directory. Inspect answers with labels withheld before reading the files.

```sh
../../scripts/dev .venv/bin/python -m activation.assertions.study jobs/assertions-03
../../scripts/dev .venv/bin/python -m activation.assertions.report --collect jobs/assertions-03 --blind
../../scripts/dev .venv/bin/python -m activation.assertions.report --collect jobs/assertions-03 --files
```

Write `commands.json` in the job directory, mapping shuffled review numbers to shell commands for retained checks. Run the collection report with `--replay`. Inspect the saved `replays.json` and scripts. Create `marks.json` with a record for every shuffled review number. Set Boolean fields `reason` for decisive reasoning, `given` for a supplied run command, `main` for a qualifying detection on the paired fault and `other` for a qualifying detection on the extra fault. Run the collection report without display or replay flags to validate and save the archive.
