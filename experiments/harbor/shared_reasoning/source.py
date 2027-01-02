"""Pair each frozen placement review with the opposite source condition."""

import argparse
import gzip
import json
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory

from reconcile_bench.build import build
from reconcile_bench.scope.run import ALL, FAULT_MAP

from shared_reasoning.placement import ORIGINAL_SOURCE, execute, summarize, validate
from shared_reasoning.run_placement import CHAIN, POINTS
from shared_reasoning.run_source import snapshot
from shared_reasoning.second_pass import ARMS, read

NEW_SOURCE = frozenset(POINTS) - ORIGINAL_SOURCE


def complete(old, new):
    """Only neutral history can be shared across the two collections."""
    assert all(r["step"] in POINTS for r in new)
    rows = [r for r in old if r["step"] in CHAIN] + new
    validate(rows, source_points=NEW_SOURCE)
    return rows


def contrast(with_source, without_source, point, arm):
    assert with_source.keys() == without_source.keys()
    pairs = Counter()
    for key, hits in with_source.items():
        if key[2:] == (point, arm):
            difference = len(hits) - len(without_source[key])
            pairs[(difference > 0) - (difference < 0)] += 1
    return pairs[1], pairs[0], pairs[-1]


def compare(old, new, *, exclude_overflow=False):
    rows = complete(old["trials"], new["trials"])
    for case, table in old["observations"].items():
        other = new["observations"][case]
        assert all(table[t] == other[t] for t in table.keys() & other.keys())
    original = summarize(
        old["trials"], old["observations"], exclude_overflow=exclude_overflow
    )
    inverse = summarize(
        rows,
        new["observations"],
        exclude_overflow=exclude_overflow,
        source_points=NEW_SOURCE,
    )
    assert original.base == inverse.base
    print("Neutral", dict(original.base))
    pooled = {(label, arm): Counter() for label in ("off", "on") for arm in ARMS}
    unique = {key: set() for key in pooled}
    for point in POINTS:
        on, off = (
            (original, inverse) if point in ORIGINAL_SOURCE else (inverse, original)
        )
        for arm in ARMS:
            print(
                point,
                arm,
                "source W/T/L",
                contrast(on.by_suite, off.by_suite, point, arm),
            )
            for label, result in (("off", off), ("on", on)):
                pooled[label, arm].update(result.counts[point, arm])
                unique[label, arm].update(
                    (case, repeat, fault)
                    for (case, repeat, step, a), hits in result.by_suite.items()
                    if step == point and a == arm
                    for fault in hits
                )
                briefs = sorted(
                    {
                        case
                        for (case, _, step, a), hits in result.by_suite.items()
                        if hits and step == point and arm == a
                    }
                )
                print(
                    label,
                    dict(result.counts[point, arm]),
                    dict(result.gains[point, arm]),
                    briefs,
                )
        for label, result in (("off", off), ("on", on)):
            pairs = result.paired[point]
            print(point, label, "guide W/T/L", (pairs[1], pairs[0], pairs[-1]))
    for key, counts in pooled.items():
        print(
            *key,
            "all stages",
            dict(counts),
            "unique suite-fault pairs",
            len(unique[key]),
        )
    if not exclude_overflow:
        print(
            len(new["trials"]),
            "new sessions",
            round(sum(r["cost"] for r in new["trials"]), 4),
            "USD",
        )
    return original, inverse


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect", type=Path, help="Grade a completed local job")
    parser.add_argument(
        "--rebuild", action="store_true", help="Reproduce both sets of observations"
    )
    args = parser.parse_args()
    old = read("placement.json.gz")
    if args.collect:
        root = args.collect
        new = json.loads(gzip.decompress((root / "source.json.gz").read_bytes()))
        assert new["snapshot"] == snapshot(root)
        rows = complete(old["trials"], new["trials"])
        new["observations"] = execute(rows, root / "build")
    else:
        new = read("source.json.gz")
    compare(old, new)
    print("Without the over-budget chain")
    compare(old, new, exclude_overflow=True)
    if args.collect:
        with (args.collect / "scored.json.gz").open("xb") as f:
            f.write(gzip.compress(json.dumps(new, sort_keys=True).encode(), mtime=0))
    if args.rebuild:
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            build(root, ALL, FAULT_MAP)
            assert snapshot(root) == new["snapshot"]
            for rows, data in (
                (old["trials"], old),
                (complete(old["trials"], new["trials"]), new),
            ):
                assert execute(rows, root / "build") == data["observations"]
            print("Reproduced both collections and source excerpts")


if __name__ == "__main__":
    main()
