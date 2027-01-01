# Does a separate review improve scope discovery?

**Keep the original tests. Use the second pass selectively.** A guided review found three more faults across repeats than an equally sized general review. The guided reviewers also proposed one invalid test and three assertions that failed on clean code. Both reviews would need validation before their additions could be accepted.

The [validation follow-up](validation.md) flagged all four guided problems while retaining the extra detections. It also checked what happens when the implementation is faulty.

## What one extra check bought

We froze 45 suites, including nine single-example controls, before requesting additional cases. One fresh reviewer looked for any important missing behavior. Another got the same request plus the scope discovery guide and the competing-rules prompt from the [previous experiment](followup.md). Neither saw the grader, hidden variants or the other review. Each could propose one new example or abstain. No reviewer could edit or remove earlier tests.

| Fixture                 | Frozen detections | With general review | With guided review |
| ----------------------- | ----------------: | ------------------: | -----------------: |
| Safeword reconciliation |             47/54 |               47/54 |              49/54 |
| Museum                  |             27/39 |               32/39 |              32/39 |
| Laundry                 |             29/39 |               34/39 |              35/39 |
| Ticket fares            |             11/12 |               11/12 |              11/12 |
| **Total**               |       **114/144** |         **124/144** |        **127/144** |

Each cell counts a given fault once per suite. A hit requires a passing assertion on clean code that fails against the seeded mistake. The 13 additional guided detections include repeated sightings of the same mistake. Three distinct faults previously missed across all repeats were detected at least once by guided review, versus two by general review.

In paired comparisons the guided reviewer won on six suites, the general reviewer won on three, and 36 tied. Both proposed 36 extra checks, abstained on all nine controls and added 32 clean passes. General review cost an estimated $1.14 and guided review $1.56. The difference is descriptive. Three repeats per brief cannot establish a general advantage.

## Where the guide helped

- On Safeword, guided reviewers twice redirected the managed location, left a stock template at the original path and checked it survived full uninstall. The frozen suites missed that fault on all three attempts.
- Both reviews recovered the temporary-room conflict and the wool-specific capacity check in every suite missing them. A second look alone helped here.
- General review twice caught a lender permission substituting for a curator signature. Guided review missed it in all three attempts.

## Why this should stay optional

The guided additions included a 14-command retry in a 12-command interface. Another asserted that the same file was both unchanged and removed. Two expected a stock template to survive full uninstall. All four general-review disagreements also expected stock content to survive. That last expectation touches the [known contract ambiguity](../reconcile_bench/README.md). Resolve the intended behavior with the owner before treating it as a defect.

Preserving the original tests prevents displacement by construction. It does not guarantee the new suggestions are correct. The trial allowed extra examples beyond the original suite budget, so it measures the value of additional review. It does not determine the best workflow phase. A sensible next experiment would validate suggestions against the interface before presenting them and require reviewers to distinguish a disputed rule from an observed failure.

## Reproduce

The [archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/second_pass.json.gz) contains 90 fresh Sonnet 5.5 sessions at medium effort on Claude Code 2.1.337. The seed was 220309. Each response was collected once. The [original comparison](README.md) and [follow-up](followup.md) supply the frozen suites. The current shared scope guide is identical to the version used in those suites. The fresh reviewers used the pinned, read-only Safeword excerpts for reconciliation and only the public contracts for the other three fixtures.

From `experiments/harbor`, using the [pinned prerequisites](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md), run the offline checks below. The second command also rebuilds the production engines to verify all supplemental Safeword cases. Neither calls a model.

```sh
.venv/bin/python -m shared_reasoning.second_pass
../../scripts/dev .venv/bin/python -m shared_reasoning.second_pass --rebuild
```

To run another paid comparison in a new directory, use `../../scripts/dev .venv/bin/python -m shared_reasoning.run_second_pass jobs/new-second-pass`. Raw logs stay under the ignored jobs directory. Review any new evidence before sharing it.
