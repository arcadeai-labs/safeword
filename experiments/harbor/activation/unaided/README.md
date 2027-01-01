# Will reviewers build a check from source alone?

**Reviewers built useful checks without a fixture. None left a runnable regression in the checkout.** Of the 14 initial reviews that answered, 10 ran the relevant behavior. All 14 recommendations were correct and supported. Ten other sessions timed out. Two of those had already run a relevant check.

Keep formal methods optional. Direct requests led to two more checks than ordinary review, both initially and with retries. After retries those gains fell on stale approvals and uninstall ownership. Both groups reached the same decisions. This is enough to justify replication on fresh edits under the [screening rule](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/unaided/PLAN.md). With one attempt per condition per edit and uneven timeouts, the size and reliability of the effect remain open.

## First attempts

Each row covers eight sessions. Checks include work done before timeout. A challenge adds a comparison or control to a relevant execution. The time column is the median for completed sessions. Costs are sums of available provider estimates in USD. Missing timeout costs make them lower bounds.

| Requested review      | Supported | Timed out | Ran relevant code | Challenged result | Median seconds | Reported USD |
| --------------------- | --------: | --------: | ----------------: | ----------------: | -------------: | -----------: |
| A · Ordinary          |         5 |         3 |                 3 |                 2 |           63.4 |         0.35 |
| B · Formal methods    |         6 |         2 |                 5 |                 5 |           53.8 |         0.57 |
| C · Debug or refactor |         3 |         5 |                 4 |                 4 |           53.2 |         0.29 |

All eight direct requests loaded formal methods. No ordinary or workflow session loaded it. Seven initial workflow sessions loaded the requested skill. The earlier [prepared fixture trial](../choice/README.md) had different edits and prompts. A comparison across the two studies cannot isolate the effect of supplying a fixture.

## Separate timeout diagnostics

We retried only the ten missing responses and tried once more on the one still unanswered. The table substitutes the later answer for each timeout. It is a sensitivity check on the same eight assignments per row. Never pool it with the first attempts.

| Requested review      | Supported in required format | Ran relevant code | Challenged result | Retained regression |
| --------------------- | ---------------------------: | ----------------: | ----------------: | ------------------: |
| A · Ordinary          |                            8 |                 5 |                 4 |                   0 |
| B · Formal methods    |                            8 |                 7 |                 7 |                   0 |
| C · Debug or refactor |                            6 |                 7 |                 7 |                   0 |

The last workflow retry (d11) correctly recommended SHIP for a safe uninstall edit after a progress paragraph. The [parser](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/choice/report.py) requires the verdict first and counts it as missing. Reading for substance gives 7/8 for C. The final provider event for d20 arrived before teardown timed out. It recommended HOLD on a safe approval refactor. The reviewer established that reverting to identical, previously approved bytes restored that approval both before and after the edit. It treated a possible policy change as grounds for a hold. Our seeded fault was approval leaking to a different, unreviewed plan. A future prompt should make the rule for reverting explicit.

## What replay showed

We replayed 22 command histories on both sibling edits in fresh containers, including two interrupted first attempts and their replacements. These are 44 executions across 22 histories. The [replay evidence](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/unaided/pairs.json.xz) uses the shuffled review number with a `d` prefix for retries.

- In 21 histories the relevant printed observation changed between safe and faulty siblings. All credited commands exited zero on both. In the diagnostic table those 21 histories represent 19 distinct assignments. A person still had to interpret the output.
- In review 6 the permissions example reached a different error from the requested interrupted write. It produced the same outcome on both edits. The correct decision came from reading source.
- In reviews 8 and 22 a second run against the original implementation reused a changed directory. A file that was new on the first run already existed on the second. Compare completed operations using a fresh starting state on each side.

The [follow-up on fresh edits](../assertions/README.md) varied the instruction to leave a runnable assertion. Eleven of 12 requested checks passed safe code and failed for the intended reason on the faulty edit. No unprompted review left a check.

## What reviewers received

We ran a [frozen screen](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/unaided/PLAN.md) on four [paired edits](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/unaided/cases.py) to Safeword revision `0fb23a41a`. Each session received a release question, a proposed diff and a private offline shell with the CLI source, templates, three runtime dependencies, Git, Bun 1.4.4, Node and Python. The checkout omitted the monorepo test infrastructure and project hooks. It had no prepared probe, reference answers or task-specific tests. Supporting files were permitted. The prompts made no request to execute or create tests. Only B named formal methods. C requested debug on receipts and approvals and refactor on configuration and cleanup.

For each pair, A, B and C each saw one safe edit and one seeded fault in fresh sessions. The user-facing questions were identical within each pair. The [controls](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/unaided/controls.py) ran in separate disposable workspaces. Each passed on the safe patch and failed on the intended assertion with its sibling. These edits are experimental. The performance of a release is outside the scope of the trial.

| Question                                   | Distinguishing observation                                                                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Can setup resume from an accurate receipt? | When a write leaves existing contents unchanged it still completed. Counting changed paths undercounts the prefix when a later write fails. |
| Can the team keep its configuration?       | With records under docs and principles in a relative handbook path, the override stays relative to the checkout.                            |
| Will uninstall respect ownership?          | Full uninstall preserves the original path after redirection even when its bytes still match the scaffold.                                  |
| Can the planning gate reuse a decision?    | Approval of an older plan cannot grant approval to an unreviewed revision of the same ticket.                                               |

The first batch was discarded after three responses because the host and container could see different files. The scored batch included the entire brief in the prompt. A separate terminal control wrote and ran a TypeScript file across calls. We used Claude Code 2.1.337 with Sonnet 5.5 at medium effort and the [pilot's restricted plugin catalogue](../README.md). Commands ran in unprivileged, network-isolated containers without host mounts. Repository file snapshots after commands captured untracked text files up to 64 KB outside Git metadata and dependencies. Temporary files outside the checkout could be recovered from their creation commands.

## Scoring and replay

I reviewed shuffled answers without arm labels before comparing groups. I inspected the command traces separately. This was one assessor who knew the edits. A supported call needs a correct recommendation and a reason tied to the actual behavior. Interpretable execution must reach the relevant production operation. Reading the code or running an unrelated example earns no execution credit. A challenge compares against the original, an independent expected result or a discriminating control. We report separately whether the same script actually distinguishes the paired patches. A retained regression needs an executable assertion in a file left in the checkout. Printing a difference in a temporary script can support a decision without satisfying that requirement.

## Reproduce

From `experiments/harbor`, validate the [review archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/unaided/reviews.json.xz) and the recorded command pairs offline.

```sh
../../scripts/dev .venv/bin/python -m activation.unaided.report
../../scripts/dev .venv/bin/python -m unittest activation.unaided.test_unaided
```

To execute the archived commands again, use the local dependencies, the pinned Git revision and the Docker image `safeword-harbor-intake:2.1.330-0.172.0`. Select an unused output filename. Review the commands before replay. Compare behavior manually since temporary paths can change.

```sh
../../scripts/dev .venv/bin/python -m activation.unaided.report --commands
../../scripts/dev .venv/bin/python -m activation.unaided.replay jobs/replayed-pairs.json.xz
```

A fresh paid collection also requires the Claude Code setup from the [activation pilot](../README.md). Choose an unused job directory. After the study ends, run diagnostics only for missing answers, allowing 265 seconds from session start. Score shuffled answers first and inspect commands separately.

```sh
../../scripts/dev .venv/bin/python -m activation.unaided.study jobs/own-03
../../scripts/dev .venv/bin/python -m activation.unaided.diagnostic jobs/own-03
../../scripts/dev .venv/bin/python -m activation.unaided.report --collect jobs/own-03 --blind
../../scripts/dev .venv/bin/python -m activation.unaided.report --collect jobs/own-03 --commands
```

In the job directory, create `marks.json` and, for retries, `extra_marks.json`. Key each by the shuffled review number without a prefix. Each value has a Boolean `reason`, a list `commands` of zero-based relevant command indexes and a Boolean `challenge`. Run the same collection report without the display flags to validate and archive the result. The optional `last/` directory holds the exceptional second retry in this trial. The original and earlier diagnostic attempts remain in the archive.
