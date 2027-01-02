"""Verify the placement archive and report paired marginal detections."""

import argparse
import gzip
import json
from collections import Counter, defaultdict
from itertools import batched
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import NamedTuple

from formal_bench.prepare import sha
from reconcile_bench.build import build
from reconcile_bench.grade import grade
from reconcile_bench.scope.run import ALL, FAULT_MAP

from shared_reasoning.run_placement import (
    CHAIN,
    DEPTH,
    GUIDE,
    POINTS,
    instruction,
    within_budget,
)
from shared_reasoning.second_pass import ARMS, read
from shared_reasoning.validation import preflight


def marginal(proposed, visible, final):
    """Return unique final gains and earlier sightings later covered anyway."""
    assert visible <= final
    return proposed - final, (proposed - visible) & final


def score_test(clean, variants):
    hits = [
        name
        for name, result in variants.items()
        if clean["status"] == "pass" and result["status"] == "fail"
    ]
    return {"clean": clean, "variants": variants, "hits": sorted(hits)}


ORIGINAL_SOURCE = frozenset({"implementation"})


def validate(rows, *, source_points=ORIGINAL_SOURCE, guide=GUIDE):
    index = {(r["case"], r["repeat"], r["step"], r["arm"]): r for r in rows}
    assert (
        len(index) == len(rows) == len(ALL) * 3 * (len(CHAIN) + len(POINTS) * len(ARMS))
    )
    for case in ALL:
        for repeat in range(3):
            history = []
            for step in (*CHAIN, *POINTS):
                for arm in ("baseline",) if step in CHAIN else ARMS:
                    row = index[case, repeat, step, arm]
                    prefix = history if step in CHAIN else history[: DEPTH[step]]
                    source = step in source_points
                    assert row["prompt"] == sha(
                        instruction(case, prefix, step, arm, source=source, guide=guide)
                    )
                    assert source or not row["reads"]
                    if step in CHAIN:
                        history.append({step: within_budget(step, row["answer"])})
                    else:
                        assert len(row["answer"]["tests"]) <= 1
    return index


def inputs(rows, case):
    tests = {t for r in rows if r["case"] == case for t in r["answer"]["tests"]}
    if starter := ALL[case][1]:
        tests.add(starter)
    return sorted(tests)


def execute(rows, engine):
    observations = {}
    for case in ALL:
        table = {}
        for group in batched(inputs(rows, case), 6):
            evidence = grade(engine, FAULT_MAP[case], list(group))
            for i, test in enumerate(group):
                table[test] = score_test(
                    evidence["clean"][i],
                    {k: f["rows"][i] for k, f in evidence["faults"].items()},
                )
        observations[case] = table
    return observations


class Summary(NamedTuple):
    base: Counter
    counts: dict[tuple[str, str], Counter]
    gains: dict[tuple[str, str], Counter]
    paired: dict[str, Counter]
    by_suite: dict[tuple[str, int, str, str], set[str]]


def summarize(
    rows,
    observations,
    *,
    exclude_overflow=False,
    source_points=ORIGINAL_SOURCE,
    guide=GUIDE,
):
    index = validate(rows, source_points=source_points, guide=guide)
    by_suite = {}
    counts = defaultdict(Counter)
    gains = defaultdict(Counter)
    paired = defaultdict(Counter)
    base = Counter()
    for case, (_, starter) in ALL.items():
        table = observations[case]
        assert sorted(table) == inputs(rows, case)
        for result in table.values():
            assert set(result["variants"]) == set(FAULT_MAP[case])
            assert result == score_test(result["clean"], result["variants"])
        for repeat in range(3):
            overflow = any(
                within_budget(step, answer) != answer
                for step in CHAIN
                if (answer := index[case, repeat, step, "baseline"]["answer"])
            )
            base["overflow"] += overflow
            if overflow and exclude_overflow:
                continue
            tests = [starter] if starter else []
            covered = set(table[starter]["hits"]) if starter else set()
            prefixes = []
            for step in CHAIN:
                source = index[case, repeat, step, "baseline"]
                for test in within_budget(step, source["answer"])["tests"]:
                    tests.append(test)
                    base[table[test]["clean"]["status"]] += 1
                    covered.update(table[test]["hits"])
                prefixes.append((set(covered), set(tests)))
            base["detected"] += len(covered)
            base["available"] += len(FAULT_MAP[case])
            base["control_errors"] += case == "simple" and (
                len(tests) != 1 or not covered
            )
            for point in POINTS:
                visible, saved = prefixes[DEPTH[point] - 1]
                deltas = {}
                for arm in ARMS:
                    row = index[case, repeat, point, arm]
                    extra = row["answer"]["tests"]
                    stats = counts[point, arm]
                    stats["usd"] += row["cost"]
                    stats["sessions"] += 1
                    stats["read_sessions"] += bool(row["reads"])
                    stats["controls_expanded"] += case == "simple" and bool(extra)
                    proposed = set()
                    if extra:
                        (test,) = extra
                        stats["duplicates"] += test in saved
                        result = table[test]
                        stats[result["clean"]["status"]] += 1
                        if preflight(test) == "accept":
                            proposed.update(result["hits"])
                        else:
                            stats["preflight_flags"] += 1
                            assert not result["hits"]
                    else:
                        stats["abstained"] += 1
                    novel, early = marginal(proposed, visible, covered)
                    stats.update(
                        gained=len(novel), early=len(early), helped=bool(novel)
                    )
                    gains[point, arm].update(sorted(novel))
                    by_suite[case, repeat, point, arm] = novel
                    deltas[arm] = len(novel)
                difference = deltas["guided"] - deltas["general"]
                paired[point][(difference > 0) - (difference < 0)] += 1
    return Summary(base, counts, gains, paired, by_suite)


def report(rows, observations, *, exclude_overflow=False):
    base, counts, gains, paired, _ = summarize(
        rows, observations, exclude_overflow=exclude_overflow
    )
    print("baseline", dict(base))
    for point in POINTS:
        for arm in ARMS:
            print(point, arm, dict(counts[point, arm]), dict(gains[point, arm]))
        print("guided vs general", dict(paired[point]))
    if not exclude_overflow:
        print(len(rows), "sessions", round(sum(r["cost"] for r in rows), 4), "USD")
    return base, counts, gains, paired


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect", type=Path, help="Grade a completed, local job")
    parser.add_argument(
        "--rebuild",
        action="store_true",
        help="Replay tests against newly built engines",
    )
    args = parser.parse_args()
    if args.collect:
        rows = json.loads(
            gzip.decompress((args.collect / "placement.json.gz").read_bytes())
        )
        validate(rows)
        recorded = execute(rows, args.collect / "build")
        with (args.collect / "scored.json.gz").open("xb") as f:
            f.write(
                gzip.compress(
                    json.dumps(
                        {"trials": rows, "observations": recorded}, sort_keys=True
                    ).encode(),
                    mtime=0,
                )
            )
    else:
        data = read("placement.json.gz")
        rows, recorded = data["trials"], data["observations"]
    report(rows, recorded)
    print("Sensitivity excluding over-budget chains")
    report(rows, recorded, exclude_overflow=True)
    if args.rebuild:
        with TemporaryDirectory() as tmp:
            build(Path(tmp), ALL, FAULT_MAP)
            assert recorded == execute(rows, Path(tmp) / "build")
            print("Reproduced all observations")


if __name__ == "__main__":
    main()
