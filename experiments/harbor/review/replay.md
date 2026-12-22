# Replay the three decisions

Run each block in Bash from the repository root with Python 3 and the [pinned repository tools](../../../AGENTS.md#local-toolchain) installed. Set up dependencies once with `scripts/dev bun install --frozen-lockfile`. The checks below use local files, no Docker, model credentials or real approvals. Compare with the [protocol](protocol.md) and [scorecard](scorecard.md).

## 1. Would the author change save a return?

```bash
set -eo pipefail
d=.project/tickets/GT6JKR-bound-the-review-loop
(cd experiments/harbor && ../../scripts/dev python3 -B -m unittest -v scenario.test_author_controls)
scripts/dev python3 -B "$d/scenario-calibration/controls.py"
scripts/dev python3 -B "$d/scenario-calibration/replay.py" | diff - "$d/scenario-calibration/calibration.csv"
scripts/dev python3 -B "$d/scenario-decision/summarize.py" | diff - "$d/scenario-decision/scorecard.csv"
scripts/dev python3 -B - "$d/scenario-destination/results.csv" << 'PY'
import csv, sys
from itertools import product
with open(sys.argv[1]) as f:
    rows = [r for r in csv.DictReader(f) if r["stage"] == "first" and r["outcome"] != "owner"]
print("host arm settled defects returns confirmed wrong")
cases = {r["case"] for r in rows}
assert len(cases) == 7
for host, arm in product(("claude", "codex"), ("baseline", "candidate")):
    drafts = [r for r in rows if (r["author"], r["arm"]) == (host, arm)]
    assert len(drafts) == 7 and {r["case"] for r in drafts} == cases
    assert all(r["verified"] == "1" for r in drafts)
    print(host, arm, len(drafts), sum(r["no_definite_defect"] == "0" for r in drafts),
          sum(r["outcome"] == "changes_requested" for r in drafts),
          sum(int(r["confirmed_clearance"]) for r in drafts),
          sum(int(r["wrong_approval"]) for r in drafts))
PY
```

Expect passing [author controls](../scenario/README.md#replay-the-scenario-author-controls), two empty diffs and four printed rows. For each host, compare the baseline and candidate with the two sides of each arrow in the [first four measures](scorecard.md#first-draft-example). The last column covers final approvals and comes from the study report.

The archive audit checks hashes, sessions, titles, recorded doctor diagnostics and reviewer routing. The destination totals reuse recorded judgments. Inspect the linked bin drafts to challenge one. **Keep the baseline** because neither host saved a return. The [archive decision](../../../.project/tickets/GT6JKR-bound-the-review-loop/scenario-decision/results.md) covers eight different interventions. Their combined counts cannot estimate the effect of this one.

## 2. Would the specialist policy pass?

This replays the arithmetic on historical counts. The first letter identifies Claude (`c`) or Codex (`x`). The second identifies the former pair (`P`) or lone specialist (`L`).

```bash
scripts/dev python3 -B - << 'PY'
import csv
from pathlib import Path
for name, floor, ceiling in [("screen", 19, 1), ("primary", 57, 3), ("adjudicated", 57, 3)]:
    with (Path("experiments/harbor/review") / (name + ".csv")).open() as f:
        rows = {r["group"]: r for r in csv.DictReader(f)}
    for host in "cx":
        pair, solo = (rows[host + policy] for policy in "PL")
        def delta(field):
            return int(solo[field]) - int(pair[field])
        counts_pass = (int(solo["hit"]) >= floor and int(solo["control_false"]) <= ceiling
                       and delta("hit") >= 0 and delta("success") >= 0
                       and delta("invalid_return") <= 0 and delta("unneeded") <= 0
                       and delta("reviews") < 0)
        print(name, host, counts_pass, "change in correct approvals", delta("success"),
              "reviews saved", -delta("reviews"))
print("Counts only. Check high-impact losses and recurring misses separately.")
PY
```

All six count comparisons should print `True`. The first 20 yielded 19 Claude and 20 Codex catches, with zero false specialist returns. At 60, the adjudicated gains are 18 and 8 correct approvals, saving 108 and 123 reviews respectively. Check severity and recurrence separately against the three misses in the scorecard before accepting the historical pass.

- [Screen](screen.csv) and [primary](primary.csv) use the original key. An intended good control covered quotes only after an edit. Applying the missing no-edit case to both policies left 19 valid starting controls per host in the first panel. Correct approvals changed from 36 → 39 to 35 → 38 on Claude and from 36 → 40 to 35 → 40 on Codex. The Codex specialist's control repair was necessary.
- [Adjudicated](adjudicated.csv) charges the quote and lap failures. A separate read of the corrected quote supplied the sixtieth good control per host. Preserve the original wrong approvals and exclude supplemental reads from workload. One incomplete baseline run earned no credit. Removing its pair still gives 211 → 236 correct approvals out of 239.

### Where the counts came from

The original research clone at `224acc23a9b14a988aaaa2b8c66ecedf10bea0f7` holds the prompts, receipts and individual grades under `.project/tickets/GT6JKR-bound-the-review-loop/combined-proof/`. The three extracts contain the header and first four groups of `twentyone/summary.csv` and `totals.csv`, then the full `adjudicated.csv`. A fresh checkout can compare counts and inspect the decision rationale. It cannot independently regrade those calls.

With that local commit available, follow its `combined-proof/replay.md` in a disposable checkout of that revision. The collector reads historical reviewer instructions from the checkout and Git history. Current prompts would change its inputs. For the final comparison use `cp_score_pilot.py` and `cp_crosscheck.py` with `WAVE` set in turn to `twentyone`, `twentytwo` and `twentythree`. Unset `WAVE`, then run `aggregate.py` and `quote_check.py`. These offline steps regenerate the tables and check the 727 saved revisions.

## 3. Does the owner receive one actionable question?

Run when no other Vitest suite is active.

```bash
scripts/dev bun run --cwd packages/cli test \
  tests/review/scenario-handoff.test.ts tests/skills/scenario-gate-language.test.ts
```

Expect both suites to pass. In [the host fixtures](../../../packages/cli/tests/review/scenario-handoff.test.ts), prefixing the question with context or mixing in another question leaves zero approvals. Present examples, boundaries and reviewer notes in a separate progress update. Send the supplied brief alone as the final reply. A direct yes in the same chat records one decision on the reviewed files. A repeat stays at one. Quotes, changed files and answers from another chat cannot authorize the transition.

[Keep the presentation fix](../../../.project/tickets/7JGDE7-keep-scenario-approval-separate/verify.md) and retain strict consent matching. These scripted Claude and Codex events show what the host accepts. They cannot establish how often a live model follows the instructions.
