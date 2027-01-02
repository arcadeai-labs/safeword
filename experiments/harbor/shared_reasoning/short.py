"""Measure how much of the full scope guide's coverage a short prompt retains."""

import argparse
import gzip
import json
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory

from reconcile_bench.build import build
from reconcile_bench.scope.run import ALL, FAULT_MAP

from shared_reasoning.placement import (
    ORIGINAL_SOURCE,
    execute,
    inputs,
    summarize,
    validate,
)
from shared_reasoning.run_placement import CHAIN, GUIDE, POINTS
from shared_reasoning.run_source import short_guide, snapshot
from shared_reasoning.second_pass import read
from shared_reasoning.source import NEW_SOURCE


def paired_rows(data):
    original, inverse = read("placement.json.gz"), read("source.json.gz")
    assert data["guide"] == short_guide() and data["snapshot"] == inverse["snapshot"]
    full = [
        r
        for r in original["trials"]
        if r["step"] in CHAIN or r["step"] in ORIGINAL_SOURCE
    ]
    full.extend(r for r in inverse["trials"] if r["step"] in NEW_SOURCE)
    assert all(r["arm"] == "guided" for r in data["trials"])
    short = [r for r in full if r["arm"] != "guided"] + data["trials"]
    validate(full, source_points=POINTS)
    validate(short, source_points=POINTS, guide=data["guide"])
    return full, short


def pool(hits):
    return {
        (case, repeat, fault)
        for (case, repeat, _), faults in hits.items()
        for fault in faults
    }


def exact(hits):
    return {(*key, fault) for key, faults in hits.items() for fault in faults}


def pairs(candidate, previous):
    assert candidate.keys() == previous.keys()
    differences = Counter()
    for key, faults in candidate.items():
        diff = len(faults) - len(previous[key])
        differences[(diff > 0) - (diff < 0)] += 1
    return differences[1], differences[0], differences[-1]


def report(data, *, exclude_overflow=False):
    full, short = paired_rows(data)
    observations = data["observations"]
    for case in ALL:
        assert sorted(observations[case]) == inputs(full + short, case)
    for name in ("placement.json.gz", "source.json.gz"):
        prior = read(name)["observations"]
        for case in ALL:
            for test in observations[case].keys() & prior[case].keys():
                assert observations[case][test] == prior[case][test]

    def score(rows, guide):
        table = {
            case: {t: observations[case][t] for t in inputs(rows, case)} for case in ALL
        }
        return summarize(
            rows,
            table,
            source_points=POINTS,
            guide=guide,
            exclude_overflow=exclude_overflow,
        )

    prior, candidate = score(full, GUIDE), score(short, data["guide"])
    assert prior.base == candidate.base
    print("Neutral", dict(prior.base))
    hits = {}
    for label, summary, arm in (
        ("general", prior, "general"),
        ("full", prior, "guided"),
        ("short", candidate, "guided"),
    ):
        hits[label] = {
            (c, n, p): v for (c, n, p, a), v in summary.by_suite.items() if a == arm
        }
        counts, faults = Counter(), Counter()
        for point in POINTS:
            stats = summary.counts[point, arm]
            counts.update(stats)
            faults.update(summary.gains[point, arm])
            print(
                label,
                point,
                stats["gained"],
                stats["fail"],
                dict(summary.gains[point, arm]),
            )
        print(label, dict(counts), dict(faults), "distinct", len(pool(hits[label])))

    for label in ("general", "full"):
        print("short vs", label, "W/T/L", pairs(hits["short"], hits[label]))
    for metric in (pool, exact):
        full_set, short_set, general_set = (
            metric(hits[k]) for k in ("full", "short", "general")
        )
        extra = full_set - general_set
        print(
            metric.__name__,
            "full retained",
            len(full_set & short_set),
            "/",
            len(full_set),
            "full-only retained",
            len(extra & short_set),
            "/",
            len(extra),
        )
        if metric is pool:
            print("full-only", sorted(extra), "lost", sorted(extra - short_set))
            print(
                "other losses",
                sorted((full_set & general_set) - short_set),
                "new vs full",
                sorted(short_set - full_set),
            )
    return hits


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect", type=Path, help="Grade all three arms together")
    parser.add_argument("--rebuild", action="store_true")
    args = parser.parse_args()
    if args.collect:
        data = json.loads(
            gzip.decompress((args.collect / "short.json.gz").read_bytes())
        )
        assert data["snapshot"] == snapshot(args.collect)
        full, short = paired_rows(data)
        data["observations"] = execute(full + short, args.collect / "build")
    else:
        data = read("short.json.gz")
    report(data)
    print("Without the over-budget neutral chain")
    report(data, exclude_overflow=True)
    if args.collect:
        with (args.collect / "scored.json.gz").open("xb") as f:
            f.write(gzip.compress(json.dumps(data, sort_keys=True).encode(), mtime=0))
    if args.rebuild:
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            build(root, ALL, FAULT_MAP)
            assert snapshot(root) == data["snapshot"]
            full, short = paired_rows(data)
            assert execute(full + short, root / "build") == data["observations"]
            print("Reproduced all three arms and source excerpts")


if __name__ == "__main__":
    main()
