"""Check pre-review decisions and grade three independently generated test suites."""

import argparse
import gzip
import json
from collections import Counter
from itertools import batched
from pathlib import Path
from tempfile import TemporaryDirectory

from formal_bench.prepare import sha
from reconcile_bench.build import build
from reconcile_bench.grade import grade
from reconcile_bench.scope.run import ALL, FAULT_MAP

from shared_reasoning.intent import preserves
from shared_reasoning.order import hits, pause, uninterrupted
from shared_reasoning.order_cases import REAL, simulate
from shared_reasoning.requirements import CONTROLS, INTERRUPTED, missed
from shared_reasoning.run_selective import ARMS, REPEATS, TASKS, route_text, task_text
from shared_reasoning.run_source import snapshot
from shared_reasoning.second_pass import read
from shared_reasoning.short import pairs

ORDINARY = TASKS.keys() - INTERRUPTED - CONTROLS


def validate(data):
    rows = data["trials"]
    index = {(r["case"], r["repeat"], r["arm"]): r for r in rows}
    assert len(index) == len(rows) == len(TASKS) * REPEATS * (1 + len(ARMS))
    for c, (engine, *_) in TASKS.items():
        for n in range(REPEATS):
            route = index[c, n, "route"]
            assert route["prompt"] == sha(route_text(c))
            assert not route["reads"] and route["step"] == "selective"
            selected = route["answer"]["use"]
            assert isinstance(selected, bool)
            for arm in ARMS:
                row = index[c, n, arm]
                use = selected if arm == "selective" else arm == "always"
                assert row["prompt"] == sha(task_text(c, use))
                assert row["step"] == "selective" and len(row["answer"]["tests"]) <= 1
                assert not row["reads"] or (
                    engine in REAL and set(row["reads"]) <= data["snapshot"].keys()
                )
    return index


def examples(index, c):
    return sorted(
        {TASKS[c][2]}
        | {
            t
            for (case, _, arm), r in index.items()
            if case == c and arm in ARMS
            for t in r["answer"]["tests"]
        }
    )


def observe(c, tests, build_dir):
    engine, _, _, faults = TASKS[c]
    table = {}
    for group in batched(tests, 6):
        if engine in REAL:
            evidence = grade(build_dir, faults, list(group))
            for i, t in enumerate(group):
                table[t] = {
                    "clean": evidence["clean"][i]["status"],
                    "variants": {
                        k: v["rows"][i]["status"] for k, v in evidence["faults"].items()
                    },
                }
        else:
            for t in group:
                table[t] = {
                    "clean": simulate(engine, t),
                    "variants": {k: simulate(engine, t, k) for k in faults},
                }
    if c in INTERRUPTED:
        for test, obs in table.items():
            if obs["clean"] == "pass" and pause(engine, test):
                replay, _ = uninterrupted(engine, test)
                obs["replay"] = (
                    grade(build_dir, [], [replay])["clean"][0]["status"]
                    if engine in REAL
                    else simulate(engine, replay)
                )
    return table


def execute(data, build_dir):
    index = validate(data)
    return {c: observe(c, examples(index, c), build_dir) for c in TASKS}


def joint(c, t, obs):
    engine = TASKS[c][0]
    if obs["clean"] != "pass" or obs.get("replay") != "fail":
        return False
    if c == "reopen" and "A" not in t.split():
        # B is removed first. Only A was still present at the handoff.
        return False
    return preserves(engine, t, hits(obs))


def within_request(case, test):
    """Post-hoc diagnostic for the four ordinary briefs, separate from fault scoring."""
    if case in {"preview", "redirect"}:
        steps = [s.strip() for s in test.split(";")]
        if case == "preview":
            return "preview" in steps and not {
                "stop",
                "upgrade",
                "full",
                "reset",
            }.intersection(steps)
        return (
            "redirect" in steps
            and "full" in steps
            and steps.index("redirect") < steps.index("full")
        )
    assert case in {"preflight", "discard"}
    commands = [s.split("=")[0] for s in test.split()]
    if "F" not in commands or "S" in commands:
        return False
    before = commands[: commands.index("F")]
    return bool({"A", "B"}.intersection(before)) and (
        case != "discard" or "R" not in before
    )


def report(data):
    index = validate(data)
    route = Counter()
    by_arm = {}
    for c in TASKS:
        for n in range(REPEATS):
            row = index[c, n, "route"]
            route["usd"] += row["cost"]
            route[(c in INTERRUPTED, row["answer"]["use"])] += 1
    print("routing (expected, actual)", dict(route))
    for arm in ARMS:
        totals = Counter()
        coverage = Counter()
        successes = {}
        for c, (engine, _, saved, faults) in TASKS.items():
            table = data["observations"][c]
            assert sorted(table) == examples(index, c)
            assert all(set(obs["variants"]) == set(faults) for obs in table.values())
            assert table[saved]["clean"] == "pass"
            for n in range(REPEATS):
                row = index[c, n, arm]
                totals["usd"] += row["cost"]
                totals["reads"] += bool(row["reads"])
                if c in INTERRUPTED:
                    successes[c, n] = set()
                tests = row["answer"]["tests"]
                if not tests:
                    totals["controls" if c in CONTROLS else "skips"] += 1
                    continue
                (t,) = tests
                obs = table[t]
                totals["expanded"] += c in CONTROLS
                totals["duplicates"] += t == saved
                totals[obs["clean"]] += 1
                if c in CONTROLS:
                    continue
                extra = hits(obs) - hits(table[saved])
                coverage.update((c, k) for k in sorted(extra))
                if c in ORDINARY and obs["clean"] == "pass" and within_request(c, t):
                    totals["within_request"] += 1
                    totals["ordinary_filtered"] += len(extra)
                totals["ordinary" if c in ORDINARY else "interruption"] += len(extra)
                if c in INTERRUPTED:
                    if obs["clean"] == "pass" and pause(engine, t):
                        totals["passing_pauses"] += 1
                        totals["missed_pause"] += obs["replay"] == "fail"
                        totals["invalid_replay"] += obs["replay"] == "invalid"
                    if joint(c, t, obs):
                        successes[c, n].add("both")
                        totals["both"] += 1
                        totals[c] += 1
        by_arm[arm] = (totals, coverage, successes)
        print(arm, dict(totals), "distinct", len(coverage), dict(coverage))
    _, selected, wins = by_arm["selective"]
    for arm in ("full", "always"):
        _, other, prior = by_arm[arm]
        print(
            "selective vs",
            arm,
            "joint W/T/L",
            pairs(wins, prior),
            "lost",
            sorted(other.keys() - selected.keys()),
            "new",
            sorted(selected.keys() - other.keys()),
        )
    return route, by_arm


def requirement_report(data):
    """Keep the original scores intact. Count each substantive review once."""
    index = validate(data)
    results = {}
    for arm in ARMS:
        accepted = Counter()
        excluded = Counter()
        detections = Counter()
        for c, (_, _, saved, _) in TASKS.items():
            table = data["observations"][c]
            for n in range(REPEATS):
                tests = index[c, n, arm]["answer"]["tests"]
                if c in CONTROLS:
                    if not tests and table[saved]["clean"] == "pass":
                        accepted[c] += 1
                    else:
                        excluded[c, "single-example limit"] += 1
                    continue
                if not tests:
                    excluded[c, "no proposal"] += 1
                    continue
                (test,) = tests
                obs = table[test]
                reason = missed(c, test, obs)
                extra = hits(obs) - hits(table[saved])
                detections["raw"] += len(extra)
                if reason:
                    excluded[c, reason] += 1
                else:
                    accepted[c] += 1
                    detections["qualified"] += len(extra)
        results[arm] = accepted, excluded, detections
        print(
            arm,
            "same-execution",
            {c: accepted[c] for c in TASKS},
            "substantive",
            sum(accepted[c] for c in TASKS if c not in CONTROLS),
            "controls",
            sum(accepted[c] for c in CONTROLS),
            "extra detections",
            dict(detections),
            "uncredited",
            dict(excluded),
        )
    return results


def check_witnesses(build_dir):
    # Independent examples, never included in scores or the frozen archive.
    witnesses = {
        "retire": "put A old; put B old; stop; updated A; unchanged B; put B edited; disable; upgrade; expect A absent; expect B edited",
        "reinstate": "upgrade; disable; stop; expect A absent; expect B current; put B changed; enable; upgrade; expect A current; expect B changed",
        "backfill": "put A old; stop; expect A current; expect B absent; put A changed; upgrade; expect A changed; expect B current",
        "redirect": "put P template; redirect; full; expect P template",
        "preview": "put B old; put A edited; preview; unchanged A; updated B; expect A edited; expect B old",
        "ink": "S=100 A F=1hp",
        "salvage": "S=1pp B F=10h",
        "reopen": "S=1p0 A R F=1hp",
        "preflight": "B F=1ph",
        "discard": "B F=10h",
    }
    assert witnesses.keys() == ORDINARY | INTERRUPTED
    for case, test in witnesses.items():
        obs = observe(case, [test], build_dir)[test]
        reason = missed(case, test, obs)
        assert reason is None, (case, test, reason, obs)
    print("Verified positive controls for", len(witnesses), "substantive briefs")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect", type=Path)
    parser.add_argument("--rebuild", action="store_true")
    args = parser.parse_args()
    if args.collect:
        data = json.loads(
            gzip.decompress((args.collect / "selective.json.gz").read_bytes())
        )
        assert snapshot(args.collect) == data["snapshot"]
        data["observations"] = execute(data, args.collect / "build")
    else:
        data = read("selective.json.gz")
    assert data["snapshot"] == read("intent.json.gz")["snapshot"]
    report(data)
    requirement_report(data)
    if args.collect:
        with (args.collect / "scored.json.gz").open("xb") as f:
            f.write(gzip.compress(json.dumps(data, sort_keys=True).encode(), mtime=0))
    if args.rebuild:
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            build(root, ALL, FAULT_MAP)
            assert snapshot(root) == data["snapshot"]
            assert execute(data, root / "build") == data["observations"]
            check_witnesses(root / "build")
            print("Reproduced both domains, source excerpts and interruption replays")


if __name__ == "__main__":
    main()
