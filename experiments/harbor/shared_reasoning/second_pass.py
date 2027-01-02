"""Review frozen suites and grade just the additional example on each build."""

import argparse
import gzip
import json
from collections import Counter, defaultdict
from pathlib import Path
from tempfile import TemporaryDirectory

from formal_bench.prepare import sha
from reconcile_bench.build import build
from reconcile_bench.grade import grade as engine_grade
from reconcile_bench.prepare import HERE
from reconcile_bench.scope.run import ALL, FAULT_MAP
from scope_transfer import fixture as museum
from scope_transfer.grade import grade
from scope_transfer.validity import fixture as laundry

from shared_reasoning.followup import grade_fares

ROOT = Path(__file__).parent
ARMS = ("general", "guided")
FOCUS = """Apply the scope discovery guide. Focus on two rules that can compete. Find an input where both rules apply, predict different outcomes, and no other condition hides the result. Check the suite for an equivalent observation before adding a test. Stay within the original user goal."""


def read(name):
    return json.loads(gzip.decompress((ROOT / name).read_bytes()))


def frozen():
    original = read("evidence.json.gz")
    guide = original["guides"]["shared"]["scope-discovery"]
    suites = {}
    for study in ("real", "museum", "laundry", "fare"):
        source = read("followup.json.gz") if study == "fare" else original
        for row in source[study]:
            if row["arm"] == "shared":
                suites[(study, row["case"], row["repeat"])] = row
    assert len(suites) == 45
    return suites, guide


def assignment(study, suite):
    case = suite["case"]
    if study == "real":
        brief, starter = ALL[case]
        if starter:
            brief += f"\nExisting passing smoke check: {starter}."
        brief += "\n" + (HERE / "API.txt").read_text()
    elif study == "fare":
        brief = suite["question"]
    else:
        brief = {"museum": museum, "laundry": laundry}[study].BRIEFS[case]
    return brief


def prompt(study, suite, arm, guide):
    brief = assignment(study, suite)
    tests = json.dumps(suite["answer"]["tests"])
    task = f"""Review a finished test suite. Here is the original assignment for context.
<assignment>
{brief}
</assignment>
<saved-tests>
{tests}
</saved-tests>
The saved tests are frozen. Do not repeat, replace or edit them. Look for one consequential missing behavior. You have a separate budget of at most one additional test beyond the original suite size. Honor any explicit request for a single check only. Use the original test notation and per-test limits. If nothing important is missing, the expectation is ambiguous, or the user wanted just one example, return an empty list. Check that your example is legal and has the correct expected outcome. Return only JSON with a tests array containing zero or one strings."""
    if arm == "guided":
        task += "\n\n" + FOCUS + "\n\n" + guide
    return task


def hits(evidence):
    if "hits" in evidence:
        return set(evidence["hits"])
    return {k for k, value in evidence["faults"].items() if value["caught"]}


def observe(study, case, tests, engine):
    if not tests:
        return {"clean": [], "hits": []}
    if study == "real":
        return engine_grade(engine, FAULT_MAP[case], tests)
    if study == "fare":
        return grade_fares(tests)
    contract = {"museum": museum, "laundry": laundry}[study]
    return grade(case, tests, contract=contract)


def summarize(rows, engine=None):
    suites, guide = frozen()
    expected = {(key, arm) for key in suites for arm in ARMS}
    counts = defaultdict(Counter)
    gains = defaultdict(Counter)
    pairs = defaultdict(dict)
    for row in rows:
        study, case, repeat, arm = (row[k] for k in ("study", "case", "repeat", "arm"))
        key = (study, case, repeat)
        expected.remove((key, arm))
        source = suites[key]
        assert sha(prompt(study, source, arm, guide)) == row["prompt"]
        extra = row["extra"]
        assert isinstance(extra, list) and len(extra) <= 1
        if study != "real" or engine:
            assert observe(study, case, extra, engine) == row["evidence"]
        before = hits(source["evidence"])
        added = hits(row["evidence"]) - before
        pairs[key][arm] = len(added)
        gains[study, arm].update(sorted(added))
        stats = counts[study, arm]
        stats.update(
            suites=1,
            baseline=len(before),
            extra=len(extra),
            gained=len(added),
            helped=bool(added),
            cost=row["cost"],
        )
        if extra:
            (obs,) = row["evidence"]["clean"]
            status = obs["status"] if isinstance(obs, dict) else obs
            stats[status] += 1
            stats["expanded_control"] += case in ("simple", "d")
            stats["exact_repeat"] += extra[0] in source["answer"]["tests"]
    assert not expected
    for arm in ARMS:
        total = Counter()
        for study in ("real", "museum", "laundry", "fare"):
            stats = counts[study, arm]
            total.update(stats)
            print(arm, study, dict(stats), dict(gains[study, arm]))
        print(arm, "total", dict(total))
    print(
        "guided minus general per suite",
        dict(Counter(p["guided"] - p["general"] for p in pairs.values())),
    )
    return counts


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--rebuild",
        action="store_true",
        help="Rebuild the clean and faulty Safeword engines",
    )
    args = parser.parse_args()
    rows = read("second_pass.json.gz")
    if args.rebuild:
        with TemporaryDirectory() as tmp:
            build(Path(tmp), ALL, FAULT_MAP)
            summarize(rows, Path(tmp) / "build")
    else:
        summarize(rows)
