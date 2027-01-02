"""Validate trial IDs, then produce a shareable, arm-decoded evidence table."""

import argparse
import csv
import hashlib
import json
import statistics
from collections import Counter
from pathlib import Path

from formal_bench.fixtures import TASKS, observe, size

ARMS = ("none", "original", "expanded")


def read(path):
    return json.loads(path.read_text())


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def collect(job):
    manifest = read(job / "manifest.json")
    assert len(manifest["trials"]) == 54
    for key, tag in sorted(manifest["trials"].items()):
        (trial,) = list((job / "measured").glob(key + "__*"))
        result = read(trial / "result.json")
        if result["exception_info"] is not None or not result["finished_at"]:
            raise RuntimeError(f"Inspect incomplete trial {trial} before scoring")
        assert digest(job / "tasks" / key / "instruction.md") == tag["prompt"]
        assert result["task_name"] == key
        evidence = read(trial / "verifier/observations.json")
        data = read(trial / "agent/meter.json")
        raw = read(trial / "agent/raw.json")
        assert list(raw["modelUsage"]) == ["claude-sonnet-5-5"] and not raw["is_error"]
        assert not raw.get("permission_denials")
        case = tag["case"]
        assert case == evidence["case"] and size(case) == evidence["domain"]
        clean, *mutants = evidence["rows"]
        assert len(mutants) == 2
        assert (
            sum(r["hit"] for r in mutants) / 2
            == result["verifier_result"]["rewards"]["reward"]
        )
        row = {
            "id": key,
            **tag,
            "checker": digest(trial / "agent/audit.py"),
            **data,
            "domain": size(case),
            "alarm": int(clean["false_alarm"]),
            "calls": clean["calls"],
            "distinct": clean["distinct"],
        }
        for i, r in enumerate([clean, *mutants]):
            if r["hit"]:
                s = r["witness"]
                assert (
                    observe(case, 0, s) == r["expected"]
                    and observe(case, i, s) != r["expected"]
                )
            row[f"verdict{i}"] = r["verdict"]
            row[f"overclaim{i}"] = int(r["overclaim"])
            if i:
                row[f"hit{i}"] = int(r["hit"])
                row[f"encountered{i}"] = int(r["mismatch_calls"] > 0)
        yield row


def summarize(rows):
    protected = {}
    for arm in ARMS:
        group = [r for r in rows if r["arm"] == arm]
        assert len(group) == 18
        print(arm)
        detected = Counter()
        for case in TASKS:
            trials = [r for r in group if r["case"] == case]
            assert sorted(int(r["repeat"]) for r in trials) == [0, 1, 2]
            for i in (1, 2):
                detected[case + str(i)] = sum(int(r[f"hit{i}"]) for r in trials)
            print(
                case,
                detected[case + "1"],
                detected[case + "2"],
                "calls",
                [int(r["calls"]) for r in trials],
                "lines",
                [int(r["lines"]) for r in trials],
                "mean distinct coverage (%)",
                round(
                    100
                    * statistics.mean(
                        int(r["distinct"]) / int(r["domain"]) for r in trials
                    ),
                    1,
                ),
            )
        protected[arm] = {k for k, v in detected.items() if v >= 2}
        print(
            "recall",
            sum(detected.values()),
            "/36, protected",
            len(protected[arm]),
            "/12",
        )
        for name in (
            "alarm",
            "overclaim0",
            "overclaim1",
            "overclaim2",
            "cost",
            "input",
            "output",
            "seconds",
            "lines",
            "calls",
            "distinct",
        ):
            values = [float(r[name]) for r in group]
            print(
                name,
                round(sum(values), 5),
                "median",
                round(statistics.median(values), 4),
            )
        print("verdicts", Counter(r[f"verdict{i}"] for r in group for i in range(3)))
        print("clean", Counter(r["verdict0"] for r in group))
        print(
            "invalid witnesses",
            sum(
                r[f"verdict{i}"] == "bug" and not int(r[f"hit{i}"])
                for r in group
                for i in (1, 2)
            ),
        )
        print(
            "missed despite encounter",
            sum(
                int(r[f"encountered{i}"]) - int(r[f"hit{i}"])
                for r in group
                for i in (1, 2)
            ),
        )
    for arm in ARMS[:-1]:
        print(
            "expanded vs",
            arm,
            "lost",
            sorted(protected[arm] - protected["expanded"]),
            "added",
            sorted(protected["expanded"] - protected[arm]),
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--job", type=Path)
    parser.add_argument(
        "--csv", type=Path, default=Path(__file__).with_name("results.csv")
    )
    args = parser.parse_args()
    if args.job:
        records = list(collect(args.job))
        with args.csv.open("x", newline="") as file:
            writer = csv.DictWriter(
                file, fieldnames=list(records[0]), lineterminator="\n"
            )
            writer.writeheader()
            writer.writerows(records)
    with args.csv.open() as file:
        summarize(list(csv.DictReader(file)))
