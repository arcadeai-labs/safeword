# Does mapping rules to tests improve scope discovery?

**Keep the original discovery instructions.** The later [paired repair study](repair/README.md) supports a separate final check within the same skill. The revision caught more faults in both comparisons. Three invalid Safeword scenarios blocked adoption, including one of the simple controls.

The [candidate](candidate.md) asks the author to connect each important rule to a plausible mistake, a starting state, and the two different outcomes. It asks the author to check that the final assertions still distinguish the outcomes and to isolate uncertain expectations. The [earlier standalone guide](../reconcile_bench/scope/standalone/README.md) already explained masking and interruptions.

[Decision criteria](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scope_transfer/plan.md) · [Public contracts and hidden faults](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scope_transfer/fixture.py) · [Suites and graded observations](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scope_transfer/evidence.json.gz) · [Reproduction](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scope_transfer/RUN.md)

## Unseen museum tasks

**The revision passed the blind comparison.** It detected 28 of 36 opportunities across the three hard briefs, up from 23. Ten of twelve faults reached the two-of-three threshold, up from eight. Both guides passed all 39 submitted tests on clean code, including three single-example controls each. No tests were invalid.

| Seeded mistake                                         |   Earlier | Candidate |
| ------------------------------------------------------ | --------: | --------: |
| Accept lender permission as a curator signature        |         0 |         0 |
| Ignore a waterproof shell                              |         3 |         3 |
| Allow a loan without permission                        |         2 |         3 |
| Let a signature override a red tag                     |         3 |         3 |
| Prefer the temporary room to a same-day move           |         3 |         2 |
| Drop the exhibition closing day                        |         3 |         3 |
| Treat yesterday's move as current                      |         3 |         3 |
| Fall back to the home room when the destination closes |         3 |         3 |
| Publish a private draft before save                    |         0 |         0 |
| Publish a draft on power loss                          |         0 |         3 |
| Discard the other steward's draft on power loss        |         0 |         2 |
| Check stale saves by text alone                        |         3 |         3 |
| **Hard briefs**                                        | **23/36** | **28/36** |
| Single-example control, wrong coat hook                |         3 |         3 |

### Where the extra detections came from

Power loss accounted for all five net gains. In the earlier suites, the other steward wrote after the interruption. That sequence cannot show loss of a pre-existing draft. Two revised suites edited the other draft before the interruption, saved it afterward and checked the displayed text.

Every shipment test used a signed crate. None tested whether a lender's permission could substitute for a missing signature. Every editing test observed the display after a later operation could hide a prematurely visible draft. One revised lookup also tested a same-day move before opening, when the temporary room could never win. With only three repeats, the results support another comparison but cannot estimate a general improvement rate.

### What was blind

An independent evaluator wrote the four contracts, grader logic and 13 faults without seeing the skill or prior benchmarks. The fixture was frozen before the revision. The guide author saw the cases only after both versions were frozen. Each fresh author received one public brief and one guide inline. Treatments were interleaved with a four-test budget per hard brief. The hard tasks forced choices because the contracts have more behaviors than the selected faults.

All 24 Sonnet 5.5 sessions finished without retries. The CLI estimated $0.203 for the earlier guide and $0.189 for the candidate. Cache usage can affect costs. The grader replayed 372 executions across clean and faulty variants. Separate [checks](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scope_transfer/test_fixture.py) covered every possible departure and room lookup and 50,000 sampled editing prefixes. Each reference witness detected exactly its own fault.

The frozen response format allowed only test strings. This trial measures what the tests detected. It cannot tell whether an author actually wrote a table, reported honest limits or would select the skill automatically. The prompts differed in several places, so the result applies to the complete revision.

## Retention on the six familiar Safeword briefs

**Keep the earlier skill active.** The candidate retained all 15 previously protected faults and raised two more above the threshold. It also increased invalid scenarios from one to three and failed one simple control. Both violate the [decision criteria](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scope_transfer/plan.md).

| Seeded mistake                                  |   Earlier | Candidate |
| ----------------------------------------------- | --------: | --------: |
| Ignore stale pin                                |         3 |         3 |
| Overwrite edited pin                            |         3 |         3 |
| Remove customization on opt-out                 |         3 |         3 |
| Omit preview update                             |         3 |         3 |
| Skip missing second workflow                    |         3 |         2 |
| Skip stale second workflow                      |         3 |         2 |
| Overwrite edit while second workflow is missing |         2 |         2 |
| Ignore principles override                      |         3 |         3 |
| Remove root ignore file matching stock content  |         0 |         0 |
| Force default namespace                         |         2 |         3 |
| Delete customized knowledge                     |         2 |         3 |
| Skip first principles creation (simple control) |         3 |         2 |
| **Original four briefs**                        | **30/36** | **29/36** |
| Ignore redirect during full cleanup             |         0 |         2 |
| Let legacy folder override preferred location   |         3 |         3 |
| Let configured root cancel file override        |         2 |         2 |
| Remove edited workflow with stale pin           |         3 |         3 |
| Leave second workflow after interrupted cleanup |         1 |         2 |
| Skip missing workflow on re-enable              |         2 |         2 |
| **Additional two briefs**                       | **11/18** | **14/18** |

The [18 new sessions](reconciliation/results.csv) used the same pinned builds, excerpts and six briefs as the [archived baseline](../reconcile_bench/scope/standalone/results.csv). They completed without retries at an estimated $1.04, compared with $1.03 previously. All 398 [scenario executions](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scope_transfer/reconciliation/evidence.json.gz) reproduced on fresh builds. No suite claimed exhaustive coverage.

Both guides produced 92 scenarios. Clean disagreements fell from 13 to 12. Eight candidate scenarios assumed stock principles survive full uninstall, a [disputed policy](../reconcile_bench/README.md#two-cautions-about-scoring). Three assumed an interruption removed a workflow first. One expected a newly created scaffold to be unchanged.

Two candidate scenarios used 13 commands against a limit of 12. A third asserted initial absence before any operation, which the [fixture](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/fixture.js) rejects. In a separate diagnostic, removing only the redundant initial enable command or initial absence check let all three pass on clean code. The retry case still caught none of its three target faults. The original scores stand.

The [validity follow-up](validity/README.md) eliminated invalid examples but lost some previously reliable detections.
