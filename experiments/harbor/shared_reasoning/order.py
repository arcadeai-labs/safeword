"""Grade new action-order assignments on clean and seeded implementations."""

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

from shared_reasoning.intent import joint_report
from shared_reasoning.order_cases import CASES, PRINT, REAL, assignment, simulate
from shared_reasoning.run_order import (
    ARMS,
    GUIDANCE,
    REMINDER,
    REPEATS,
    prompt,
    trial_flags,
)
from shared_reasoning.run_source import snapshot
from shared_reasoning.second_pass import read
from shared_reasoning.short import pairs

CONTROLS = {"single", "one"}
PAUSES = set(CASES) - CONTROLS - {"relocate"}


def validate(data, reminder=REMINDER):
    assert data["reminder"] == reminder
    rows = data["trials"]
    index = {(r["case"], r["repeat"], r["arm"]): r for r in rows}
    assert len(rows) == len(index) == len(CASES) * REPEATS * len(ARMS)
    for case in CASES:
        for n in range(REPEATS):
            for arm in ARMS:
                row = index[case, n, arm]
                assert row["step"] == "order" and row["prompt"] == sha(
                    prompt(case, arm, reminder)
                )
                assert len(row["answer"]["tests"]) <= 1
                assert not row["reads"] or (
                    case in REAL and set(row["reads"]) <= data["snapshot"].keys()
                )
    return index


def examples(index, case):
    tests = {
        t for (c, _, _), r in index.items() if c == case for t in r["answer"]["tests"]
    }
    tests.add(assignment(case)[1])
    return sorted(tests)


def execute(data, engine, reminder=REMINDER):
    index = validate(data, reminder)
    observations = {}
    for case in CASES:
        table = {}
        for batch in batched(examples(index, case), 6):
            if case in REAL:
                evidence = grade(engine, REAL[case][-1], list(batch))
                for i, t in enumerate(batch):
                    table[t] = {
                        "clean": evidence["clean"][i]["status"],
                        "variants": {
                            k: v["rows"][i]["status"]
                            for k, v in evidence["faults"].items()
                        },
                    }
            else:
                for t in batch:
                    table[t] = {
                        "clean": simulate(case, t),
                        "variants": {k: simulate(case, t, k) for k in PRINT[case][-1]},
                    }
        observations[case] = table
    return observations


def hits(obs):
    return {
        k for k, v in obs["variants"].items() if v == "fail" and obs["clean"] == "pass"
    }


def pause(case, test):
    if case in REAL:
        return "stop" in (s.strip() for s in test.split(";"))
    return any(s.startswith("S") for s in test.split())


def report(data, reminder=REMINDER):
    index = validate(data, reminder)
    records = {}
    for domain, cases in (("Safeword", REAL), ("Printer", PRINT)):
        by_arm = {}
        for arm in ARMS:
            totals, coverage = Counter(), Counter()
            found = {}
            for case in cases:
                table = data["observations"][case]
                assert sorted(table) == examples(index, case)
                assert all(
                    set(obs["variants"]) == set(cases[case][-1])
                    for obs in table.values()
                )
                saved = assignment(case)[1]
                assert table[saved]["clean"] == "pass"
                baseline = hits(table[saved])
                for n in range(REPEATS):
                    row = index[case, n, arm]
                    totals["usd"] += row["cost"]
                    totals["sessions"] += 1
                    totals["reads"] += bool(row["reads"])
                    new = set()
                    if row["answer"]["tests"]:
                        (test,) = row["answer"]["tests"]
                        obs = table[test]
                        totals[obs["clean"]] += 1
                        totals["expanded"] += case in CONTROLS
                        totals["duplicates"] += test == saved
                        if (
                            case in PAUSES
                            and obs["clean"] != "invalid"
                            and pause(case, test)
                        ):
                            totals["pauses"] += 1
                            totals["passing_pauses"] += obs["clean"] == "pass"
                        new = hits(obs) - baseline
                    else:
                        totals[
                            "abstained" if case in CONTROLS else "extra_abstentions"
                        ] += 1
                    found[case, n] = new
                    totals["gained"] += len(new)
                    coverage.update((case, fault) for fault in sorted(new))
            by_arm[arm] = found
            records[domain, arm] = (totals, coverage)
            print(domain, arm, dict(totals), len(coverage), dict(coverage))
        print("reminder W/T/L", pairs(by_arm["reminder"], by_arm["full"]))
        print(
            "lost",
            sorted(
                records[domain, "full"][1].keys()
                - records[domain, "reminder"][1].keys()
            ),
        )
    return records


def uninterrupted(case, test):
    """Change just the first partial operation, preserving subsequent commands."""
    if case in REAL:
        steps = [s.strip() for s in test.split(";")]
        i = steps.index("stop")
        asserted = i + 1 < len(steps) and steps[i + 1].split()[0] in {
            "expect",
            "created",
            "updated",
            "removed",
            "unchanged",
        }
        steps[i] = "upgrade"
        return "; ".join(steps), asserted
    i = test.index("S")
    return test.replace("S", "F", 1), test.startswith("S=", i)


def replay(data, engine):
    outcomes = {}
    for case in sorted(PAUSES):
        outcomes[case] = {}
        for test, obs in data["observations"][case].items():
            if obs["clean"] == "pass" and pause(case, test):
                changed, _ = uninterrupted(case, test)
                outcomes[case][test] = (
                    grade(engine, [], [changed])["clean"][0]["status"]
                    if case in REAL
                    else simulate(case, changed)
                )
    return outcomes


def failed_before_invalid_step(case, test):
    """Sensitivity only. Did an assertion fail before a later illegal printer step?"""
    changed, _ = uninterrupted(case, test)
    steps = changed.split()
    return any(
        simulate(case, " ".join(steps[:end])) == "fail" for end in range(1, len(steps))
    )


def pause_report(data, outcomes, reminder=REMINDER):
    index = validate(data, reminder)
    counts = {
        (domain, arm): Counter() for domain in ("Safeword", "Printer") for arm in ARMS
    }
    for case in sorted(PAUSES):
        domain = "Safeword" if case in REAL else "Printer"
        found = {arm: {} for arm in ARMS}
        for arm in ARMS:
            stats = counts[domain, arm]
            for n in range(REPEATS):
                stats["requests"] += 1
                tests = index[case, n, arm]["answer"]["tests"]
                found[arm][n] = set()
                if not tests:
                    stats["abstained"] += 1
                    continue
                (test,) = tests
                if data["observations"][case][test]["clean"] != "pass" or not pause(
                    case, test
                ):
                    stats["no_passing_pause"] += 1
                    continue
                status = outcomes[case][test]
                assert status in {"pass", "fail", "invalid"}
                stats["passing_pauses"] += 1
                stats["immediate_assertion"] += uninterrupted(case, test)[1]
                stats[status] += 1
                if status == "fail":
                    found[arm][n].add("missed")
                elif status == "invalid" and case in PRINT:
                    stats["failed_before_invalid_step"] += failed_before_invalid_step(
                        case, test
                    )
        print(
            case,
            "detected",
            *(sum(map(len, found[arm].values())) for arm in ARMS),
            "reminder W/T/L",
            pairs(found["reminder"], found["full"]),
        )
    for key, stats in counts.items():
        print("Uninterrupted replay", *key, dict(stats))
    return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect", type=Path)
    parser.add_argument("--rebuild", action="store_true")
    trial_flags(parser)
    args = parser.parse_args()
    reminder = GUIDANCE[args.trial]
    with_replay = args.trial != "order"
    if args.collect:
        data = json.loads(
            gzip.decompress((args.collect / "order.json.gz").read_bytes())
        )
        assert snapshot(args.collect) == data["snapshot"]
        data["observations"] = execute(data, args.collect / "build", reminder)
        if with_replay:
            data["replay"] = replay(data, args.collect / "build")
    else:
        data = read(f"{args.trial}.json.gz")
    report(data, reminder)
    if with_replay:
        assert data["snapshot"] == read("order.json.gz")["snapshot"]
        pause_report(data, data["replay"], reminder)
        joint_report(validate(data, reminder), data["observations"], data["replay"])
    if args.collect:
        with (args.collect / "scored.json.gz").open("xb") as f:
            f.write(gzip.compress(json.dumps(data, sort_keys=True).encode(), mtime=0))
    if args.rebuild:
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            build(root, ALL, FAULT_MAP)
            assert snapshot(root) == data["snapshot"]
            assert execute(data, root / "build", reminder) == data["observations"]
            print("Reproduced both domains and the source snapshot")
            outcomes = replay(data, root / "build")
            if with_replay:
                assert outcomes == data["replay"]
                print("Reproduced missed-pause results")
            else:
                pause_report(data, outcomes)


if __name__ == "__main__":
    main()
