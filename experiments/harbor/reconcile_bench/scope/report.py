"""Compare familiar and held-out tasks separately. No new charges for offline replay."""

import argparse
import gzip
import json
from collections import Counter
from pathlib import Path

from reconcile_bench.cases import BRIEFS
from reconcile_bench.report import ARMS, export, metrics
from reconcile_bench.scope.run import ALL, FAULT_MAP, HERE, NEW


def compare(rows, cases, candidate="revised"):
    controls = ARMS if candidate == "revised" else (*ARMS, "revised")
    protected = {}
    for arm in (*controls, candidate):
        group = [r for r in rows if r["arm"] == arm]
        assert len(group) == 3 * len(cases)
        detected = Counter()
        for case in cases:
            suites = [r for r in group if r["case"] == case]
            assert sorted(r["repeat"] for r in suites) == [0, 1, 2]
            for row in suites:
                outcomes = row["caught"].split()
                assert set(outcomes) <= FAULT_MAP[case].keys()
                detected.update(outcomes)
        protected[arm] = {k for k, v in detected.items() if v >= 2}
        print(arm, {k: detected[k] for case in cases for k in FAULT_MAP[case]})
        print(
            {
                key: round(sum(r[key] for r in group), 6)
                for key in (
                    "count",
                    "scenarios",
                    "alarms",
                    "invalid",
                    "overclaim",
                    "cost",
                )
            },
            "protected",
            len(protected[arm]),
        )
    for arm in controls:
        print(
            candidate,
            "vs",
            arm,
            "lost",
            sorted(protected[arm] - protected[candidate]),
            "added",
            sorted(protected[candidate] - protected[arm]),
        )


def summarize(rows):
    prior = [
        metrics(d)
        for d in json.loads(
            gzip.decompress((HERE.parent / "evidence.json.gz").read_bytes())
        )
    ]
    assert len(rows) == 36 and len({r["id"] for r in rows + prior}) == 72
    print("Regression checks, baselines from the prior job")
    compare(prior + [r for r in rows if r["case"] in BRIEFS], BRIEFS)
    print("New briefs, all conditions measured together")
    compare([r for r in rows if r["case"] in NEW], NEW)
    print("Cost of new trials", round(sum(r["cost"] for r in rows), 6))


def followup(rows):
    earlier = [
        metrics(d)
        for root in (HERE.parent, HERE)
        for d in json.loads(gzip.decompress((root / "evidence.json.gz").read_bytes()))
    ]
    assert len(rows) == 18 and len({x["id"] for x in rows + earlier}) == 90
    for group in [BRIEFS, NEW]:
        print("Regression only", list(group))
        compare([r for r in earlier + rows if r["case"] in group], group, "concrete")
    print("Follow-up cost", round(sum(r["cost"] for r in rows), 6))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--job", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--followup", action="store_true")
    parser.add_argument("--replay", action="store_true")
    args = parser.parse_args()
    args.out = args.out or (HERE / "followup" if args.followup else HERE)
    export(args, ALL, FAULT_MAP, followup if args.followup else summarize)
