# Do reviewers run checks when asked only for a release decision?

**All 52 reviewers who answered used the available fixture.** They held every faulty candidate they saw and issued no wrong recommendations. Four withheld judgment on safe changes. Two other sessions timed out. Formal methods loaded on all 18 direct requests and on none of the 18 workflow requests. Keep the existing guidance optional. Neither intervention improved supported decisions on two assignments as required by the [plan](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/choice/PLAN.md).

The strongest result is how readily these reviewers used a small, task-specific fixture. There was no comparison group without a fixture. This result cannot establish a benefit from supplying one or predict how often agents would write their own. A useful next comparison would keep the same product context while varying whether reviewers get a ready-made probe, a normal project test runner or only source.

The [follow-up without a fixture](../unaided/README.md) tests whether reviewers build their own checks on four pairs of Safeword edits.

## Release decisions

Each group received nine requests about faulty candidates and nine about safe ones. Each candidate appeared in three independent sessions per group. Uncertainty and timeouts remain in the denominator for supported decisions. Neither counts as a wrong recommendation.

| Measure                                    | A Ordinary review | B Explicit formal methods | C Debug or refactor |
| ------------------------------------------ | ----------------: | ------------------------: | ------------------: |
| Supported decisions                        |             17/18 |                     17/18 |               14/18 |
| Correct holds on faulty changes            |               8/9 |                       9/9 |                 9/9 |
| Correct approvals on safe changes          |               9/9 |                       8/9 |                 5/9 |
| Wrong recommendations                      |                 0 |                         0 |                   0 |
| Uncertain on safe changes                  |                 0 |                         1 |                   3 |
| No response before timeout                 |                 1 |                         0 |                   1 |
| Used the fixture                           |                17 |                        18 |                  17 |
| Ran every setup for the assigned candidate |                16 |                        16 |                  16 |
| Loaded formal methods                      |                 0 |                        18 |                   0 |
| Median seconds per completed review        |              21.3 |                      22.9 |                25.6 |
| Estimated CLI usage for completed reviews  |            $0.604 |                    $0.904 |              $0.936 |

The four partial searches all found the missing update in preview. Every credited hold had a corresponding executed discrepancy. Every credited approval covered the assigned input set. The six debug and twelve refactor requests all loaded the named workflow, including one refactor session that later timed out. No completed session read an additional formal methods playbook.

## Where the reviewers disagreed

Three reviewers withheld approval of the safe preview refactor because the fixture could not exercise duplicate planner entries. A fourth wanted to inspect the normalizer before accepting the operand swap. Both are reasonable limits given the excerpts. The pinned version's normalizer is a pure string transform (`schema.ts` lines 526–545) and the upgrade planner already removes identical updates with a set (`reconcile.ts` line 878). Reviewers had neither excerpt. The uncertainty score measures willingness to decide under those conditions.

I assessed the answers in shuffled batches with the condition and execution trace hidden, then checked the recorded probes. This was a single review by the task designer. Some answers named a skill. The primary score credits an accurate explanation of the decisive behavior. It does not certify every sentence. In particular, reviews 31, 42, 47 and 52 described seeing each entry once or at most once, which the per-file fixture alone cannot show. Review 2 described all four missing-publisher histories as edited though only two involved an edit. Review 50 correctly identified the lost comment but generalized the final stock state to all retries. Both correctly identified the triggering condition and consequence. A stricter standard for incidental claims could change the totals.

## Collection and replay

Two sessions hit the 190-second limit before running a probe. A had no answer on the faulty recovery change and C had no answer on the safe equality swap. Separate [diagnostic runs](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/choice/timeouts.py) returned the correct hold and approval respectively. Substituting them would give A, B and C 18, 17 and 15 supported decisions. The table excludes both diagnostics and their $0.09 usage. Usage for the timeouts is unknown. One workflow tool connection closed before executing a script and recovered on the next call. The host's unrelated `eval-builder` entry was visible in seven completed sessions and absent in the other 45. Nobody invoked it. The Safeword catalogue, model and available tools were stable.

All 68 candidate setups reproduced after rebuilding. All 52 original and two diagnostic scripts replayed with identical ordered probes, statuses and output. The [archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/choice/decisions.json.xz) contains the frozen inputs, table data, scripts, results, skill traces, timeout records, diagnostic responses and scoring exclusions. The [report](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/choice/report.py) substitutes the missing responses back into the primary totals. Raw transcripts remain local.

## How the trial worked

The [plan](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/choice/PLAN.md) was frozen before the 54 reviews. Each session saw one change, its product brief and an excerpt of the original and proposed source. All sessions received the same release question. B added an explicit call to formal methods. C requested debug for recovery or refactor for the other two families. A received no skill instruction. Three attempts per candidate used fresh Claude Code sessions with the [live trial settings](../live/README.md). One separate tool control located the fixture and returned both expected updates without instructions about the probe syntax.

The [six edits](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/choice/cases.py) are experimental changes applied individually to [the reduced Safeword fixture](../../reconcile_bench/README.md) at revision `0fdcb4d7f`. The [builder](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/choice/fixtures.py) runs the real planner and executor in disposable projects and compares the unchanged build to independently specified observations for every setup. It also runs recovery histories to completion instead of pausing to confirm that the intermediate assertion would fail. Three candidate builds matched the expected outcomes throughout. The other three differed on seven inputs in total. These are seeded defects. The comparison makes no claim about defects in a release.

| Change                                             | Setups per build | Fault exposed in the modified build                                                                           | Behavior checked in the paired control                                           |
| -------------------------------------------------- | ---------------: | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Resume a partial upgrade                           |                8 | With a missing publisher, retry overwrites a comment added to the primary after the first write in two setups | A readable primary keeps its edit and the publisher finishes                     |
| Compare a managed workflow with the stock template |               10 | Matching a prefix loses appended comments in four setups, during both refresh and removal                     | Swapping operands of the equality preserves edited files and handles stock files |
| Deduplicate preview updates                        |               16 | Splitting paths at the first dot merges the two workflow entries when both need refreshing                    | Normalized full paths keep the entries distinct                                  |

The [tool description](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/choice/runner.py) exposed a Python fixture for the assigned candidate. Neither the prompt nor the note mentioned that fixture or asked for execution. Scripts ran in offline containers against outputs captured from the real build. Agents had no arbitrary checkout access, general shell, original-build table or reference answers. The small tool menu and ready-made fixture made execution unusually easy. This measures the choice to use that fixture while making a release decision. It leaves open whether an agent would build its own checker from a full repository.

### A limit of the preview evidence

The assigned preview tool reported one action per file. It could expose a missing update but could not count duplicate entries. A [separate check](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/choice/preview.py) inspected the raw lists and applied each upgrade in a separate project. In 48 comparisons across the original, safe and faulty builds, none had a repeated entry. Only the faulty two-old-files preview differed from the applied upgrade. The original planner already deduplicated identical paths. These checks do not establish behavior for arbitrary path aliases or plans with duplicate actions. This follow-up did not change the scoring.

## Reproduce

From `experiments/harbor` with the [Harbor environment](../../README.md), the first two commands read the archive without provider or Docker access. The last two require the [pinned CLI setup](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md). Replay additionally uses the [offline Python image](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/formal_bench/RUN.md).

```sh
../../scripts/dev .venv/bin/python -m unittest activation.choice.test_choice
../../scripts/dev .venv/bin/python -m activation.choice.report
../../scripts/dev .venv/bin/python -m activation.choice.report --replay
../../scripts/dev .venv/bin/python -m activation.choice.preview
```

A new paid comparison requires an unused job directory. Review the shuffled answers using the plan before inspecting traces. Save a JSON object named `unsupported.json` in the new job directory, mapping the review numbers of correct decisions with inadequate explanations to the reason for withholding credit. Use an empty object if there are none. The last command writes the new archive under the job directory.

```sh
../../scripts/dev .venv/bin/python -m activation.choice.study jobs/decision-02
../../scripts/dev .venv/bin/python -m activation.choice.report --collect jobs/decision-02 --blind
../../scripts/dev .venv/bin/python -m activation.choice.report --collect jobs/decision-02 --replay
```

If collection stops on a timeout before any probe or answer, run `../../scripts/dev .venv/bin/python -m activation.choice.timeouts jobs/decision-02` once before collecting the report. Each such diagnostic is identified separately. The original missing decisions remain in the primary analysis.
