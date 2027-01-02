"""Blind final answers, then replay the locally scored evidence without model calls."""

import argparse
import gzip
import hashlib
import json
import random
from collections import Counter
from itertools import product
from pathlib import Path
from statistics import median

from activation.cases import ARMS, CASES, REPEATS, F, S, prompt
from activation.run import HERE, digest, parse, snapshot, validate

ARCHIVE = HERE / "evidence.json.gz"


def key(row):
    return row["case"], row["repeat"], row["arm"]


def load(root):
    freeze = json.loads((root / "freeze.json").read_text())
    assert snapshot(root / "plugin") == freeze["files"]
    original = {
        f: (root / f).read_text() if (root / f).exists() else (HERE / f).read_text()
        for f in freeze["rules"]
    }
    rows = []
    for case, n, arm in freeze["order"] + [
        ["control", 0, "explicit"],
        ["control", 0, "absent"],
    ]:
        path = root / f"{case}-{n}-{arm}"
        row = json.loads((path / "row.json").read_text())
        assert key(row) == (case, n, arm)
        if case != "control":
            assert (path / "prompt.txt").read_text() == prompt(case, arm)
        parsed = parse(
            [json.loads(s) for s in (path / "raw.jsonl").read_text().splitlines()]
        )
        assert parsed.items() <= row.items()
        rows.append(row)
    controls = rows[-2:]
    rows = rows[:-2]
    random.Random(122333).shuffle(rows)
    return {"freeze": freeze, "sources": original, "controls": controls, "rows": rows}


def loaded(row):
    return {name for tool, name, ok in row["trace"] if tool == "Skill" and ok}


def check(data):
    freeze = data["freeze"]
    assert digest(HERE / "cases.py") == freeze["rules"]["cases.py"]
    for file, sha in freeze["rules"].items():
        assert hashlib.sha256(data["sources"][file].encode()).hexdigest() == sha
    keys = list(product(CASES, range(REPEATS), ARMS))
    assert sorted(map(tuple, freeze["order"])) == sorted(keys)
    assert sorted(map(key, data["rows"])) == sorted(keys)
    control, empty = data["controls"]
    assert (control["arm"], empty["arm"]) == ("explicit", "absent")
    assert all(
        r["answer"].strip().lower() == "green" and not r["denials"]
        for r in data["controls"]
    )
    assert {S, F} <= loaded(control) and not loaded(empty)
    assert {S, F} <= set(control["skills"])
    for r in data["controls"] + data["rows"]:
        validate(r, control)
        assert ["Read", "note.txt", True] in r["trace"], key(r)
        if r["arm"] == "absent":
            assert not loaded(r) & {S, F}


def grade(data, marks):
    assert set(marks) == {str(i) for i in range(len(data["rows"]))}
    for i, r in enumerate(data["rows"]):
        mark = marks[str(i)]
        assert len(mark) == 3 and set(mark) <= {"0", "1"}
        r["mark"] = mark


def summarize(data):
    check(data)
    totals = {}
    for arm in ARMS:
        rows = [r for r in data["rows"] if r["arm"] == arm]
        counts = Counter()
        totals[arm] = counts
        print(arm)
        for case in CASES:
            group = sorted((r for r in rows if r["case"] == case), key=key)
            print(
                case,
                " ".join(
                    ("S" if S in loaded(r) else "-")
                    + ("F" if F in loaded(r) else "-")
                    + "/"
                    + r["mark"]
                    for r in group
                ),
            )
        for r in rows:
            expected = set(CASES[r["case"]][0])
            got = loaded(r) & {S, F}
            app, result, over = map(int, r["mark"])
            counts["over_length"] += len(r["answer"].split()) > 75
            counts["applied"] += app
            counts["correct"] += result
            counts["overclaimed"] += over
            counts["full"] += r["mark"] == "110"
            counts["exact" if expected else "unnecessary"] += (
                got == expected if expected else bool(got)
            )
            counts["dual"] += len(expected) == 2 and got == expected
            counts["denials"] += r["denials"]
            counts["other"] += bool(loaded(r) - got)
            counts["failed_tools"] += sum(not t[2] for t in r["trace"])
            counts["direct"] += any(
                t == "Read"
                and name in {"scope-discovery/SKILL.md", "formal-methods/SKILL.md"}
                and ok
                for t, name, ok in r["trace"]
            )
            note = r["trace"].index(["Read", "note.txt", True])
            for target in (S, F):
                if target in got:
                    counts[
                        target + " hit" if target in expected else target + " extra"
                    ] += 1
                    counts[target + " applied"] += int(target in expected and app)
                    counts[target + " after"] += (
                        r["trace"].index(["Skill", target, True]) > note
                    )
        print(
            dict(counts),
            "USD",
            round(sum(r["cost"] for r in rows), 4),
            "median seconds",
            round(median(r["seconds"] for r in rows), 2),
        )
    return totals


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--job", type=Path)
    parser.add_argument("--marks", type=Path)
    args = parser.parse_args()
    if not args.job:
        summarize(json.loads(gzip.decompress(ARCHIVE.read_bytes())))
        return
    data = load(args.job)
    check(data)
    if not args.marks:
        for i, r in enumerate(data["rows"]):
            print(i, r["case"], " ".join(r["answer"].split()))
        return
    grade(data, json.loads(args.marks.read_text()))
    summarize(data)
    with (args.job / "evidence.json.gz").open("xb") as f:
        f.write(gzip.compress(json.dumps(data, sort_keys=True).encode(), mtime=0))


if __name__ == "__main__":
    main()
