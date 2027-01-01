# Does mapping existing assertions improve the next test?

**Keep ordinary review as the default.** Computed feedback gave the highest total, 23 additional detections against 22 for ordinary review. The entire one-detection advantage came from file placement. The feedback group caught fewer distinct faults and lost repeated protection against a pricing error. No intervention met the [decision criteria](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/mapping/PLAN.md).

The useful signal is local. On Safeword, a short mapping instruction found both the ownership and cleanup failures together on all three attempts. Ordinary review did that once. Adding computed feedback did it twice. In the [maintenance follow-up](../maintenance/README.md), scope discovery with mapping tied ordinary review at 19 detections across five new tasks.

## Matched comparison

Each condition had 15 substantive sessions and three requests to leave a single example alone. The same five saved suites already caught eight of 24 seeded faults. Each reviewer could add one test. The [verifier](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/mapping/checks.py) credited a hidden fault once per attempt only if the existing suite missed it, the addition passed cleanly and that same test failed on the faulty variant. No saved tests were changed.

| Measure                                       | A Ordinary | B Scope discovery | C Scope plus mapping | D Mapping plus computed feedback |
| --------------------------------------------- | ---------: | ----------------: | -------------------: | -------------------------------: |
| Additional detections                         |         22 |                19 |                   21 |                               23 |
| Different additional faults                   |         11 |                 9 |                    9 |                               10 |
| Additional faults caught at least twice       |          7 |                 6 |                    7 |                                8 |
| Reviews adding at least one detection         |      15/15 |             13/15 |                13/15 |                            15/15 |
| Additional detections on Safeword             |          7 |                 7 |                    9 |                                8 |
| Unusable responses                            |          0 |                 0 |                    2 |                                0 |
| Wrong clean expectations among runnable tests |          0 |                 0 |                    0 |                                0 |
| Single-example limits respected               |        3/3 |               3/3 |                  3/3 |                              3/3 |
| Estimated CLI cost                            |     $0.521 |            $0.712 |               $0.752 |                           $0.781 |
| Median session seconds                        |        6.6 |               8.0 |                 10.5 |                             10.2 |

The 27-detection ceiling below is the **best possible total with one extra test per task in each of three rounds**. It comes from enumerating every legal input and checking both outputs. A single test can expose several faults. Repeats measure consistency on these five assignments. They do not represent 15 independent products.

| Additional detections by task |   A |   B |   C |   D | Ceiling |
| ----------------------------- | --: | --: | --: | --: | ------: |
| Assembly gate                 |   3 |   1 |   1 |   3 |       3 |
| Freight pricing               |   5 |   5 |   5 |   5 |       6 |
| Shared message                |   7 |   6 |   6 |   7 |       9 |
| Safeword file placement       |   4 |   4 |   6 |   5 |       6 |
| Safeword interrupted rollout  |   3 |   3 |   3 |   3 |       3 |
| Total                         |  22 |  19 |  21 |  23 |      27 |

## Why the totals differ

- **File placement.** The saved suite leaves the repository ignore file unchecked during root cleanup. It also omits full uninstall after redirecting the principles file. The addition below puts an unedited copy in a team-controlled location and checks both files. It detects two independently injected removal errors. A and B chose this combination once each, C three times and D twice.
- **Freight.** All conditions scored five. D caught checking rebate eligibility too early twice versus zero for A, but caught applying the coupon before the cap once versus twice for A. It missed the requirement to preserve all previously repeated protections. A test that expects a rebate when the price is above the threshold both before and after discount cannot establish which price was used.
- **Gate.** C returned an extra row number inside one test and two competing JSON answers in another. Neither received credit. B's two visitor alarm tests were relevant and correct but missed the seeded staff-only exception. The hidden faults sample plausible failures. They do not measure every useful test.
- **Recovery.** Every reviewer tested edited content during opt-out. None caught losing a primary edit when the publisher was missing and reviews remained enabled. Every group also missed the file override being ignored under a configured directory. These two Safeword faults remain undetected despite the mapping guidance.

```text
ROOT MOVED STOCK FULL => STOCK STOCK
```

The [finite model and Safeword adapter](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/mapping/fixtures.py) translate this row into a project-root configuration with redirected principles, stock bytes in both files, full uninstall and exact observations at both paths.

## What was tested

The [runner](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/mapping/study.py) randomized 72 fresh Claude Code 2.1.337 sessions with Sonnet 5.5, medium effort and the same restricted plugin environment as the [earlier pilot](../README.md). There were no retries, denied actions or failed tools. The CLI estimated $2.77 for the scored sessions, excluding registration control, model construction and local verifier runtime. None of A's substantive sessions loaded a skill. All 45 substantive sessions across B, C and D loaded scope discovery. The control prompt was identical in all groups. No control loaded either skill.

C added a short instruction to identify the saved input, assertion and plausible error for each rule and to check for masking. D received the same instruction plus a computed report of skipped outputs, untested single-field contrasts and missing pairs. This implements [finite-domain analysis](../../../../packages/cli/templates/skills/formal-methods/SPEC_DISAMBIGUATION.md) without another skill invocation. The report uses the public contract and saved tests only. No author saw the seeded mutations, scores or other answers. D measures the value of supplied analysis. It does not measure whether an agent would build an accurate model unaided.

All groups had to list saved tests explicitly checking both outputs. All 59 parseable substantive responses identified those rows correctly, including the response with an invalid test string. The malformed answer was unscorable. This narrow question may itself prompt coverage inspection. It does not validate semantic claims in the prose or show whether the author actually constructed an internal map. All runnable proposals concerned the assigned decision. The interface constrained the possible topics. None duplicated an existing check without adding an observation. No mapped intervention is justified on invalid output or tool adherence alone.

### Verification and limits

The [frozen archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/mapping/mapping.json.gz) stores the inputs' digests, session order, responses, compact tool traces, clean outputs and variant outcomes. Before collection the harness checked every legal input in the six tasks, 117 including the control. It confirmed that each of the 24 seeded faults has a distinguishing case. Two already-detected message faults share the same failing input set when both outputs are asserted. They differ in which output fails and neither enters additional scores.

The 52 placement and recovery inputs ran through isolated builds of the reduced Safeword fixture at revision `0fdcb4d7f`. Four executions of a faulty missing-file variant could not reach a legal pause and earned no detection. The clean engine agreed with the finite reference throughout. A separate build reproduced the entire table. The assembly, freight and message simulations have independent reference checks across all 64 inputs. The task author knew the injected defects. These are fresh prompts on a mix of new simulations and familiar Safeword mutations. They establish behavior in this harness only.

From `experiments/harbor` with the [pinned setup](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md), replay locally without model calls.

```sh
../../scripts/dev .venv/bin/python -m unittest activation.mapping.test_mapping
../../scripts/dev .venv/bin/python -m activation.mapping.report
../../scripts/dev .venv/bin/python -m activation.mapping.report --rebuild
```

For another paid comparison, use an unused directory. The first command makes one registration control call and 72 reviews. The second validates local transcripts and creates an archive in the job directory.

```sh
../../scripts/dev .venv/bin/python -m activation.mapping.study jobs/map-02
../../scripts/dev .venv/bin/python -m activation.mapping.report --collect jobs/map-02
```
