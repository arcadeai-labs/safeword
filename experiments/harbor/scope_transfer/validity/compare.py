"""Recalculate the adoption decision from published observations."""

import gzip
import json
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent


def read(path):
    return json.loads(gzip.decompress(path.read_bytes()))


def summarize(rows, simple):
    hits = Counter()
    clean = Counter()
    controls = 0
    for row in rows:
        outcome = row["evidence"]
        statuses = [s if isinstance(s, str) else s["status"] for s in outcome["clean"]]
        clean.update(statuses)
        if row["case"] == simple and statuses == ["pass"]:
            controls += 1
        for fault, result in outcome["faults"].items():
            hits[(row["case"], fault)] += int(bool(result["caught"]))
    protected = {key for key, value in hits.items() if value >= 2}
    hard = sum(n for (case, _), n in hits.items() if case != simple)
    print(
        len(rows),
        "sessions",
        sum(hits.values()),
        "detections including controls,",
        hard,
        "excluding controls,",
        len(protected),
        "protected including controls,",
        controls,
        "simple passes,",
        dict(clean),
        "USD",
        round(sum(r["cost"] for r in rows), 4),
    )
    return hits, protected, controls, clean


def compare(title, groups, simple):
    scores = {}
    print(title)
    for name, rows in groups.items():
        assignments = {(r["case"], r["repeat"]) for r in rows}
        assert len(rows) == len(assignments) == (18 if simple == "simple" else 12)
        assert {r for c, r in assignments if c == simple} == {0, 1, 2}
        print(name, end=" ")
        scores[name] = summarize(rows, simple)
    hits, protected, controls, clean = scores["validity"]
    for name, (counts, prior, _, _) in scores.items():
        assert hits.keys() == counts.keys()
        if name != "validity":
            print(
                "vs",
                name,
                "gained",
                sorted(protected - prior),
                "lost",
                sorted(prior - protected),
            )
    for key in sorted(hits):
        print(*key, *(s[0][key] for s in scores.values()))
    _, before, _, prev = scores["baseline"]
    passed = (
        before <= protected
        and controls == 3
        and clean["invalid"] <= prev["invalid"]
        and clean["fail"] <= prev["fail"]
    )
    return passed, bool(protected - before)


def arms(data):
    return {
        key: [r for r in data if r["arm"] == key]
        for key in ("baseline", "candidate", "validity")
        if any(r["arm"] == key for r in data)
    }


if __name__ == "__main__":
    original = HERE.parents[1] / "reconcile_bench/scope/standalone"
    reconciliation = {
        "baseline": read(original / "evidence.json.gz"),
        "candidate": read(HERE.parent / "reconciliation/evidence.json.gz"),
        "validity": read(HERE / "reconciliation/evidence.json.gz"),
    }
    museum = (
        read(HERE.parent / "evidence.json.gz")["trials"]
        + read(HERE / "museum.json.gz")["trials"]
    )
    fresh = read(HERE / "blind.json.gz")["trials"]
    results = [
        compare("Safeword", reconciliation, "simple"),
        compare("Museum", arms(museum), "d"),
        compare("Blind", arms(fresh), "d"),
    ]
    print(
        "Adopt"
        if all(ok for ok, _ in results) and any(gained for _, gained in results)
        else "Retain baseline"
    )
