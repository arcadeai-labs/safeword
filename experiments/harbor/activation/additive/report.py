"""Score only what each proposal adds to the exact archived submission."""

import argparse
import gzip
import json
import re
from collections import Counter
from pathlib import Path
from statistics import median
from tempfile import TemporaryDirectory

from reconcile_bench.build import build
from reconcile_bench.scope.run import ALL, FAULT_MAP

from activation.additive.focus import REMINDER
from activation.additive.trial import ARMS, BASE, HERE, freeze, inputs, originals
from activation.cases import F, S
from activation.execution.score import CAL, TASKS, decode, hits, run_tests, verify_build
from activation.report import loaded
from activation.run import digest, parse, validate


def proposal(answer):
    text = answer.strip()
    fence = re.fullmatch(r"```(?:json)?\s*\n(.*?)\n\s*```", text, re.DOTALL)
    try:
        obj = json.loads(fence[1] if fence else text)
    except ValueError:
        return None
    if obj == {"tests": []}:
        return []
    tests = decode("single", text)
    return tests or None


def outcome(base, row):
    tests = proposal(row["answer"])
    case = base["case"]
    evidence = row["evidence"]
    assert len(evidence) == len(tests or [])
    if tests is None:
        return "malformed", set()
    if not tests:
        return "abstain", set()
    if case == "single":
        return "expanded", set()
    if evidence[0]["clean"] != "pass":
        return evidence[0]["clean"], set()
    if tests[0] in decode(case, base["answer"]):
        return "duplicate", set()
    return "pass", hits(evidence) - hits(base["evidence"])


def collect(root, engine):
    frozen = json.loads((root / "freeze.json").read_text())
    assert frozen == json.loads(json.dumps(freeze(root)))
    base = originals()
    control = json.loads((root / "control-0-explicit/row.json").read_text())
    rows = []
    for c, n, a in frozen["order"]:
        path = root / f"{c}-{n}-{a}"
        row = json.loads((path / "row.json").read_text())
        assert (row["case"], row["repeat"], row["arm"]) == (c, n, a)
        assert (path / "prompt.txt").read_text() == inputs(base[c, n], a)[0]
        raw = [json.loads(s) for s in (path / "raw.jsonl").read_text().splitlines()]
        assert parse(raw).items() <= row.items()
        tests = proposal(row["answer"])
        row["evidence"] = run_tests(engine, c, tests) if tests else []
        rows.append(row)
    return {"freeze": frozen, "control": control, "rows": rows}


def verify(data, engine=None):
    base = originals()
    assert data["freeze"]["hashes"][BASE.name] == digest(BASE)
    assert {(c, n) for c in (TASKS | CAL) for n in range(3)} == base.keys()
    control = data["control"]
    assert {S, F} <= loaded(control)
    keys = [[r["case"], r["repeat"], r["arm"]] for r in data["rows"]]
    assert keys == data["freeze"]["order"]
    assert sorted(keys) == sorted([c, n, a] for c, n in base for a in ARMS)
    for row in data["rows"]:
        validate(row, control)
        assert ["Read", "note.txt", True] in row["trace"]
        c = row["case"]
        tests = proposal(row["answer"])
        if tests and (engine or c in CAL or c == "credit"):
            assert run_tests(engine, c, tests) == row["evidence"]
    if engine:
        for (c, _), row in base.items():
            assert run_tests(engine, c, decode(c, row["answer"])) == row["evidence"]


def summarize(data, engine=None):
    verify(data, engine)
    base = originals()
    output = {}
    for label, tasks in (("main", TASKS), ("calibration", CAL)):
        before = Counter()
        for (c, _), prior in base.items():
            if c in tasks and c != "single":
                before.update(hits(prior["evidence"]))
        print(label, "original", before.total(), dict(before))
        paired = {}
        for arm in ARMS:
            counts = Counter()
            added = Counter()
            rows = [r for r in data["rows"] if r["arm"] == arm and r["case"] in tasks]
            for r in rows:
                c, n = r["case"], r["repeat"]
                prior = base[c, n]
                status, extra = outcome(prior, r)
                targets = loaded(r) & {S, F}
                counts["tool errors"] += sum(not ok for _, _, ok in r["trace"])
                counts["denials"] += r["denials"]
                if c == "single":
                    counts["control " + status] += 1
                    counts["unneeded"] += bool(targets)
                    continue
                counts["any"] += bool(targets)
                counts["exact"] += targets == set(tasks[c][0])
                counts[status] += 1
                counts["suites improved"] += bool(extra)
                counts["fully clean gains"] += (
                    len(extra)
                    if all(e["clean"] == "pass" for e in prior["evidence"])
                    else 0
                )
                counts["pause"] += len(extra & hits(r["evidence"], True))
                paired.setdefault((c, n), {})[arm] = len(extra)
                added.update(extra)
                if extra or status not in {"pass", "abstain"}:
                    print(c, n, status, sorted(extra), proposal(r["answer"]))
            combined = before + added
            assert before <= combined
            output[label, arm] = (counts, before, added)
            print(
                arm,
                dict(counts),
                "added",
                dict(added),
                "total",
                combined.total(),
                "new threshold",
                sorted(k for k in added if before[k] < 2 <= combined[k]),
                "usd",
                round(sum(r["cost"] for r in rows), 4),
                "median",
                round(median(r["seconds"] for r in rows), 2),
            )
        print(
            "guided minus ordinary",
            dict(Counter(p["guided"] - p["ordinary"] for p in paired.values())),
        )
    return output


def focus(root, data, engine):
    """Score the six exploratory reruns separately from the frozen comparison."""
    base = originals()
    if root:
        archive = json.loads((root / "freeze.json").read_text())
        assert archive["plugin"] == data["freeze"]["plugin"]
        assert archive["reminder"] == REMINDER
        rows = []
        for c, n, a in archive["order"]:
            path = root / f"{c}-{n}-{a}"
            assert (path / "prompt.txt").read_text() == inputs(base[c, n], a)[
                0
            ] + REMINDER
            row = json.loads((path / "row.json").read_text())
            assert (
                parse(
                    [
                        json.loads(s)
                        for s in (path / "raw.jsonl").read_text().splitlines()
                    ]
                ).items()
                <= row.items()
            )
            rows.append(row)
        tests = [proposal(r["answer"])[0] for r in rows]
        for row, obs in zip(rows, run_tests(engine, "layout", tests), strict=True):
            row["evidence"] = [obs]
        archive["rows"] = rows
    else:
        archive = json.loads((HERE / "focus.json").read_text())
        rows = archive["rows"]
        if engine:
            tests = [proposal(r["answer"])[0] for r in rows]
            assert run_tests(engine, "layout", tests) == [
                r["evidence"][0] for r in rows
            ]
    assert (
        archive["reminder"] == REMINDER
        and archive["plugin"] == data["freeze"]["plugin"]
    )
    assert [[r["case"], r["repeat"], r["arm"]] for r in rows] == [
        k for k in data["freeze"]["order"] if k[0] == "layout"
    ]
    for r in rows:
        validate(r, data["control"])
        print(
            "focus",
            r["repeat"],
            r["arm"],
            loaded(r),
            outcome(base["layout", r["repeat"]], r),
        )
    print("focus USD", sum(r["cost"] for r in rows))
    if root:
        with (root / "focus.json").open("x") as f:
            json.dump(archive, f, sort_keys=True, indent=2)
            f.write("\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect", type=Path)
    parser.add_argument("--rebuild", action="store_true")
    parser.add_argument("--focus", type=Path)
    args = parser.parse_args()
    with TemporaryDirectory() as tmp:
        engine = None
        if args.collect or args.rebuild or args.focus:
            build(Path(tmp), ALL, FAULT_MAP)
            engine = Path(tmp) / "build"
            verify_build(engine)
        if args.focus:
            focus(
                args.focus,
                json.loads(gzip.decompress((HERE / "additive.json.gz").read_bytes())),
                engine,
            )
        elif args.collect:
            data = collect(args.collect, engine)
            summarize(data)
            with (args.collect / "additive.json.gz").open("xb") as f:
                f.write(
                    gzip.compress(json.dumps(data, sort_keys=True).encode(), mtime=0)
                )
        else:
            data = json.loads(gzip.decompress((HERE / "additive.json.gz").read_bytes()))
            summarize(data, engine)
            focus(None, data, engine)


if __name__ == "__main__":
    main()
