# Can formal methods guidance help agents find missing reconciliation tests?

**Keep the original guide as the comparison standard.** The expanded version caught 25 of 36 seeded failures, compared with 26 each for the original and no guide. It cost 24% more than the original. A one-detection difference is too small to establish a winner. The clearest result is that every condition missed the same two preservation hazards.

[Trial data](results.csv) · [Suites and observations](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/evidence.json.gz) · [Frozen plan](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/plan.md) · [Reproduce the run](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md) · [First pilot](../formal_bench/README.md)

## What the agents missed

- **Who owns a file when its bytes match a template?** All nine path suites put custom content in the repository's root `.gitignore`. Ordinary content comparison already protects that case. If the repository root is the namespace, the file must be excluded even when its bytes happen to match the managed template. Removing the exclusion passed every suite. The distinguishing test was `root; put G template; full; expect G template`. The [repository test](../../../packages/cli/tests/reconcile-namespace-root.test.ts#L262) also explains how pre-existing files can mask this rule.
- **What changes between an interruption and a retry?** All nine retry suites exercised a partial upgrade. Only one included an intervening edit in a valid retry test. It started with both files present, so it missed the bug that overwrote the user's first file when the second was still missing. The distinguishing test was `stop; put A changed; upgrade; expect A changed`. Only two suites caught the separate bug that skipped creating the missing second workflow.

These are deliberately seeded faults in isolated builds. The frozen production code passed both examples. The first test combines two kinds of ownership. The second combines partial completion with a user action. Testing those dimensions separately left both holes open.

The [scope follow-up](scope/README.md) compares two revisions and records the [worked examples and remaining gaps](scope/followup/README.md).

## Results from December 21, 2026

| Guidance | Detection opportunities caught | Faults caught at least twice | Clean failures / submitted scenarios | Invalid scenarios | Median author time | Estimated cost |
| -------- | -----------------------------: | ---------------------------: | -----------------------------------: | ----------------: | -----------------: | -------------: |
| None     |                          26/36 |                         9/12 |                                 6/57 |                 0 |            12.26 s |         $0.611 |
| Original |                          26/36 |                         9/12 |                                 0/57 |                 1 |            13.23 s |         $0.702 |
| Expanded |                          25/36 |                         8/12 |                                 2/56 |                 2 |            14.89 s |         $0.872 |

Each cell below counts suites detecting a fault out of three independent sessions. The first three briefs had a starter test that missed every assigned fault. Excluding the simple control, authors added 23/33 detections with no guide, 24/33 with the original and 23/33 with the expanded guide.

| Brief          | Hidden regression                                                           | None | Original | Expanded |
| -------------- | --------------------------------------------------------------------------- | ---: | -------: | -------: |
| Workflow       | Skips refreshing a stale version                                            |    3 |        3 |        3 |
| Workflow       | Overwrites edited pinned workflow                                           |    3 |        3 |        3 |
| Workflow       | Deletes custom workflow on opt-out                                          |    3 |        3 |        3 |
| Workflow       | Omits managed updates from preview                                          |    3 |        3 |        3 |
| Retry          | Skips a missing second file                                                 |    0 |        1 |        1 |
| Retry          | Skips a stale second file                                                   |    3 |        3 |        3 |
| Retry          | Overwrites an edit while the second file is absent                          |    0 |        0 |        0 |
| Paths          | Ignores the principles override                                             |    3 |        3 |        3 |
| Paths          | Treats the root ignore file as a managed file                               |    0 |        0 |        0 |
| Paths          | Forces the default namespace regardless of configuration or legacy location |    2 |        2 |        1 |
| Paths          | Deletes customized knowledge during full cleanup                            |    3 |        3 |        3 |
| Simple control | Skips initial principles creation                                           |    3 |        2 |        2 |

The expanded guide fell below the planned two-of-three threshold on forced default namespace selection. It added no new fault above that threshold. No suite claimed coverage of all possible histories. All nine simple-control sessions chose a single ordinary example. All 36 sessions requested the three source excerpts.

## Two cautions about scoring

**Every clean failure concerned the same ambiguous rule.** Eight scenarios across six suites expected an unedited principles template to survive full uninstall. The [comment on full uninstall](../../../packages/cli/src/reconcile.ts#L949) says project knowledge survives. The [implementation](../../../packages/cli/src/reconcile.ts#L357) checks whether content matches the scaffold and whether a path override applies. A separate full-schema check confirmed that ordinary uninstall preserves the stock, edited and redirected cases. Full uninstall deletes the stock template and preserves edited or redirected cases. The table counts these disagreements as false alarms against the frozen implementation. The intended product rule deserves clarification before treating them as agent mistakes.

**The harness rejected two reasonable preconditions.** One original and one expanded control checked file absence before the first operation. The fixture required an operation first, while the prompt only required an assertion afterward. Removing the redundant initial absence check in a separate replay made both tests pass on clean code and catch their fault. The resulting totals would be **26, 27 and 26**. The official table retains the original scores. One additional expanded retry test exceeded the stated 12-command limit.

## How the benchmark works

Harbor 0.25.0 ran four [briefs](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/cases.py) in three conditions with three attempts each. A fresh Claude Code process using Sonnet 5.5 at medium effort received a brief, an optional inline guide and the same [test vocabulary](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/API.txt). It could read selected production source excerpts. Each author chose up to six tests and stated the scope of the evidence. The verifier received the tests and assigned builds without the condition label. Authors could tell whether they had guidance.

The [fixture](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/fixture.js) uses the real planner, executor, templates and four managed file definitions from revision `0fdcb4d7f`. An interruption applies only the first planned file action. Each scenario starts with an empty temporary project, with the context's Git flag enabled. A detection requires an assertion to pass on clean code and fail on an isolated faulty build. Invalid tests receive no credit. Multiple observations of the same fault in one suite count once.

All four Harbor calibration trials earned full reward. All 36 measured sessions completed without retries or infrastructure failures. Rebuilding reproduced the prompts and source excerpts. Fresh builds reproduced all 770 scenario executions, including invalid results. The run took 3 minutes 29 seconds. CLI estimates totaled $2.1844 including cache effects, plus $0.0118 for a separate Read check. Cost estimates are independent of invoicing.

This pilot measures test selection within a supplied vocabulary. It does not evaluate automatic skill activation, unrestricted repository discovery, real process crashes, solver use or code repair. Three attempts per brief leave substantial uncertainty. The scenarios within a suite are correlated.

## Next decision

Test a short addition to the original guide on new, unseen cases. Ask the agent to choose two conditions that can interact, construct a case where the ordinary safeguard would mask a missing rule, and identify the observation that distinguishes them. Compare against both baselines. Require a gain on a previously missed class without losing any protected class or increasing clean failures. Keep these cases as regression checks once their answers are known.
