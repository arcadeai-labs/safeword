# Did bounded model checking improve scenario review?

**Keep the current specialist review.** Both Claude and Codex caught both
missing behaviors unaided. Adding a model-generated example to the review
context changed none of the eight paired verdicts. The [decision rule](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scenario/bounded/plan.md)
required an additional catch on each host. Neither host had room to improve.

| Result across both reviewers                                | Released review | With model example |
| ----------------------------------------------------------- | --------------: | -----------------: |
| Missing behavior identified as a blocker                    |             4/4 |                4/4 |
| Same behavior incorrectly flagged despite a named Desk test |             0/4 |                0/4 |
| Other blockers about the initial display                    |               4 |                  3 |
| Out-of-scope demands confirmed                              |               0 |                  0 |
| Approvals / requests for changes                            |           2 / 6 |              2 / 6 |
| First reviews                                               |               8 |                  8 |
| Sum of elapsed seconds across calls and fixture checks      |          165.74 |             166.24 |
| Claude reported USD                                         |        0.505824 |           0.520468 |
| Codex reported tokens                                       |          67,794 |             67,882 |

These are one-shot paired observations. Calls overlapped. Codex supplied
no dollar receipts, so total spend is unknown. The timing excludes writing
the models and drafts. No author, repair, owner or follow-up review ran.
These numbers cannot establish savings in total review rounds or cost.

## What each reviewer saw

The [two synthetic tickets](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scenario/bounded/cases.json) set a limit of three button presses
per session. Each feature contained 13 of the 14 possible nonempty histories.
For the counter, Add → Remove → Add should show one reservation. For the
palette, Flip → Pin → Flip should show red with blue still pinned.
Each covered variant supplied that exact observation in a named Desk test.
The reviewers saw no answer key. I designed the two omissions and wrote the
transition models by hand, so these were favorable examples for the checker.

The [checker](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scenario/bounded/model.py) tried ignoring a repeated transition and resetting a
field on a repeated button press. It searched for faulty variants consistent
with every supplied feature row, then found a history that distinguished each
surviving fault from the Rule. Only the assisted arm received an advisory
example in dimensions.md. Both variants got the same hint so a reviewer
had to check for equivalent proof. A hint had no authority to block approval.

All 16 packaged scenario reviews on 76ca56f0c verified the requested
targets, host, model and verdict. The [runner](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scenario/bounded/trial.py) used the repository's
[isolated review harness](../../../../.project/tickets/GT6JKR-bound-the-review-loop/scenario-contrasts/review.py)
and Harbor's usage meter. All ledgers matched and Gherkin lint passed.
Doctor exited 1 in the synthetic projects. Its ticket-specific advisory
concerned the missing phase anchor. These were isolated reviews, not a full
Harbor workflow run.

I read each blocking finding against the frozen criteria. Both hosts flagged
the missing observation in each gap draft and credited the named check in
each covered draft. Codex separately asked for proof of the display before
the first press in all four baseline calls and three assisted calls. The
assisted palette gap review omitted that finding. Claude never blocked on
it. The rules define the starting state but only explicitly require display
after each press. Treat the initial display as ambiguous. The single
difference cannot establish that the hint distracted the reviewer.

## Why the examples overstate the checker's reach

After the trial I restored each complete table, then removed one observation
at a time. The two mutation rules exposed **2/14** counter omissions and
**4/14** palette omissions, including both selected for the live trial.
A set difference found all 28 absent histories because these fixtures define
a tiny, exact input space. This measures missing rows only. A list of inputs
cannot establish that a row expects the correct output or recognize proof
elsewhere. The [offline tests](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scenario/test_bounded.py) include a complete table
with a wrong expected color and a replay of the earlier
[equipment calibration](../relend-calibration-scorecard.md).

Keep these cases as evaluation controls. Reconsider integration only on
independently sourced cases where the current reviewer misses a concrete
fault and simple enumeration is insufficient. Include the cost of turning
the accepted rules and actual scenarios into a trustworthy model.

## Reproduce from the repository root

The offline replay checks input hashes and review metadata against the
[original receipts](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scenario/bounded/receipts.tar.gz), prints every blocking finding for
manual grading, and reruns the omission check.

```sh
scripts/dev python3 -B experiments/harbor/scenario/bounded/replay.py
(cd experiments/harbor && ../../scripts/dev python3 -B -m unittest scenario.test_bounded scenario.test_author_controls)
```

To collect new results, run the following with a new output directory.
Omitting `--live` runs just fixture checks. Including it requests 16
native reviews with the local Claude and Codex accounts and may incur costs.

```sh
scripts/dev python3 -B experiments/harbor/scenario/bounded/trial.py experiments/harbor/jobs/bounded-new --live
```
