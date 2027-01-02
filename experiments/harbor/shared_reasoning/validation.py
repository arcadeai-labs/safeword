"""Compare checks on the frozen supplemental tests, without editing any assertions."""

import argparse
from collections import Counter, defaultdict
from pathlib import Path
from tempfile import TemporaryDirectory

from formal_bench.prepare import sha
from reconcile_bench.build import build
from reconcile_bench.scope.run import ALL, FAULT_MAP

from shared_reasoning.run_validation import proposal, request
from shared_reasoning.second_pass import ARMS, frozen, hits, observe, read, summarize


def preflight(test):
    """Cheap Safeword sanity checks only. The fixture owns the full grammar."""
    steps = [s.split() for s in test.split(";") if s.strip()]
    if len(steps) > 12:
        return "invalid"
    contents, reports = {}, {}
    operated = asserted = False
    for op, *args in steps:
        if op in {"upgrade", "reset", "full", "stop", "preview"}:
            operated = True
            contents.clear()
            reports.clear()
        elif op == "put" and len(args) == 2:
            contents.pop(args[0], None)
        elif op in {"expect", "created", "updated", "removed", "unchanged"}:
            if not operated or len(args) != (2 if op == "expect" else 1):
                return "invalid"
            asserted = True
            state = contents if op == "expect" else reports
            value = args[1] if op == "expect" else op
            if state.setdefault(args[0], value) != value:
                return "conflict"
    return "accept" if asserted else "invalid"


def replay_decision(observation):
    status = observation.get("status") if isinstance(observation, dict) else observation
    return {"pass": "accept", "invalid": "invalid", "fail": "review"}.get(
        status, "inconclusive"
    )


def assess(rows, judgments, suites, engine=None):
    by_hash = {j["prompt"]: j for j in judgments}
    assert len(by_hash) == len(judgments)
    used = set()
    totals = defaultdict(Counter)
    for row in rows:
        if not row["extra"]:
            continue
        key = proposal(row)
        study, case, test = key
        digest = sha(request(key, suites))
        used.add(digest)
        review = by_hash[digest]["decision"]
        assert review in {"invalid", "conflict", "review", "accept"}
        static = preflight(test) if study == "real" else "accept"
        evidence = row["evidence"]
        if study != "real" or engine:
            assert observe(study, case, [test], engine) == evidence
        (observed,) = evidence["clean"]
        replay = replay_decision(observed)
        # No fault identities, grading results or previous coverage go into a check.
        decisions = {
            "preflight": static,
            "blind": review,
            "preflight+blind": static if static != "accept" else review,
            "preflight+run": static if static != "accept" else replay,
        }
        before = hits(suites[study, case, row["repeat"]]["evidence"])
        additions = hits(evidence) - before
        for method, decision in decisions.items():
            stats = totals[row["arm"], method]
            stats[decision] += 1
            if decision == "accept":
                stats["missed_problem"] += replay != "accept"
                stats["gains"] += len(additions)
            else:
                stats["held_clean"] += replay == "accept"
        # Present an actually faulty implementation in place of the reference.
        # Does the same test stay visible as a discrepancy, rather than being discarded?
        for fault in additions:
            (faulty,) = evidence["faults"][fault]["rows"]
            assert static == "accept" and replay_decision(faulty) == "review"
            totals[row["arm"], "preflight+run"]["faults_routed_to_review"] += 1
    assert used == set(by_hash)
    return totals


def report(engine=None):
    rows = read("second_pass.json.gz")
    judgments = read("validation.json.gz")
    suites, _ = frozen()
    summarize(rows)
    totals = assess(rows, judgments, suites, engine)
    print(
        len(judgments),
        "independent assessments, USD",
        round(sum(j["cost"] for j in judgments), 4),
    )
    for arm in ARMS:
        for method in ("preflight", "blind", "preflight+blind", "preflight+run"):
            print(arm, method, dict(totals[arm, method]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rebuild", action="store_true")
    if parser.parse_args().rebuild:
        with TemporaryDirectory() as tmp:
            build(Path(tmp), ALL, FAULT_MAP)
            report(Path(tmp) / "build")
    else:
        report()
