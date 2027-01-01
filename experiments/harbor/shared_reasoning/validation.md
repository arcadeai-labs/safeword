# Can we validate scope suggestions without hiding a defect?

**Yes, on these frozen proposals.** Check the test against the interface first. Run it when a safe fixture is available. Keep runnable failures visible for investigation. When execution is unavailable, an independent contract review can identify questionable assertions, but it also put one passing test on hold.

## What we tested

The [second-pass study](second_pass.md) produced 36 suggestions per arm. Both reviewers abstained on nine single-example controls. We froze the suggestions, kept all original tests and evaluated the proposals without editing a single assertion. Repeated identical proposals within the same brief shared a decision. That left 61 distinct inputs across 72 suggestions.

| Guided proposals                    | Problems flagged, out of 4 | Passing examples held, out of 32 | Added detections retained, out of 13 |
| ----------------------------------- | -------------------------: | -------------------------------: | -----------------------------------: |
| Interface checks alone              |                          2 |                                0 |                                   13 |
| Independent reviewer alone          |                          4 |                                1 |                                   13 |
| Interface checks plus reviewer      |                          4 |                                1 |                                   13 |
| Interface checks plus reference run |                          4 |                                0 |                                   13 |

The guided suites retained **127/144 detections** across repeats. The general review control retained **124/144**. The interface checks alone missed all four general-review disagreements. Both independent review and reference execution flagged all four and kept all ten added detections from that arm.

A detection counts only when a proposed example passes on the reference implementation and fails with a seeded fault that the original suite missed. The reference run therefore has a built-in advantage. The independent reviewer did not see reference outcomes, hidden faults, the parent suite or whether the suggestion came from a guided reviewer.

## What the four flagged cases mean

| Proposed check                                                         | How to handle it                                                                                                                                                                     |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A retry with 14 commands in a 12-command interface                     | Return for a shorter legal example. The reviewer alone missed the length violation and instead questioned the first interruption.                                                    |
| The same root file is both unchanged and removed by one operation      | Resolve the contradiction. These report categories are mutually exclusive.                                                                                                           |
| Two proposals expect a stock principles file to survive full uninstall | Keep both discrepancies visible. In the pinned revision the code removes the template, while the comment suggests preservation. The product owner needs to decide the intended rule. |

The reviewer also questioned whether a child rides free on an ordinary day. That fare example passed and added no new seeded detection. A correct test can still expose unclear wording.

## What a failing run tells us

A discrepancy by itself cannot distinguish a bad expectation from a real product bug. We substituted the faulty observations for the reference observations for every newly detected fault. All 13 guided failures and all 10 general-review failures went to review. None were classified as malformed tests. This checks the routing rule. It does not demonstrate that a model can diagnose every failure.

The interface checks cover a subset of Safeword’s command language, including the step budget, operation boundaries and mutually exclusive assertions. The other fixtures use their own evaluators. Missing or inconclusive execution evidence provides no approval. Do not change expected values just to make an assertion pass.

## Reproduce

The [assessment archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/validation.json.gz) stores 61 independent Sonnet 5.5 assessments with medium effort, one per distinct proposal and no retries. The CLI reported $1.69 across both arms. The reviewer received the public contract and a single test. For Safeword it could also read the three pinned source excerpts. The model was the same one that authored the tests, in fresh sessions. This is a retrospective comparison on known fixtures. It does not establish the best workflow phase or justify automatic adoption on other projects.

From `experiments/harbor`, use the [pinned setup](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md). These commands do not call a model.

```sh
.venv/bin/python -m unittest shared_reasoning.test_validation
.venv/bin/python -m shared_reasoning.validation
../../scripts/dev .venv/bin/python -m shared_reasoning.validation --rebuild
```

The last command rebuilds Safeword’s clean and faulty engines and compares fresh observations with the frozen ones. To repeat the paid review separately, run `../../scripts/dev .venv/bin/python -m shared_reasoning.run_validation jobs/new-validation` with a new job directory. The runner leaves logs and the new archive in that directory for inspection.
