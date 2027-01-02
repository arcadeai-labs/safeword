"""Grade literal tests against isolated fixtures. No model-generated code is executed."""

import argparse
import gzip
import json
import re
from collections import Counter
from itertools import product
from pathlib import Path
from statistics import median
from tempfile import TemporaryDirectory

from reconcile_bench.build import build
from reconcile_bench.cases import REV
from reconcile_bench.grade import grade
from reconcile_bench.scope.run import ALL, FAULT_MAP
from scope_transfer import fixture

from activation.cases import REPEATS, F, S
from activation.execution.fresh import FAULTS, PRICES, TASKS, controls, credit
from activation.execution.study import BOOK, CAL, HERE, request
from activation.report import loaded
from activation.run import digest, parse, snapshot, validate


def decode(case, answer):
    text = answer.strip()
    fenced = re.fullmatch(r"```(?:json)?\s*\n(.*?)\n\s*```", text, re.DOTALL)
    try:
        obj = json.loads(fenced[1] if fenced else text)
    except ValueError:
        return []
    if not isinstance(obj, dict) or set(obj) != {"tests"}:
        return []
    tests = obj["tests"]
    limit = {"single": 1, "credit": 5}.get(case, 4)
    if (
        not isinstance(tests, list)
        or not 1 <= len(tests) <= limit
        or not all(isinstance(t, str) for t in tests)
    ):
        return []
    return tests


def permitted(case, test):
    steps = [s.strip() for s in test.split(";") if s.strip()]
    if case == "single":
        return [" ".join(s.split()) for s in steps] == ["upgrade", "expect P template"]
    if case != "recover":
        return True
    ops = [s for s in steps if s in {"full", "upgrade", "preview", "stop", "reset"}]
    return ops in (["stop", "upgrade"], ["upgrade", "stop", "upgrade"])


def run_tests(engine, case, tests):
    keys = fixture.WITNESSES[case] if case in CAL else FAULTS[case]
    if case in CAL or case == "credit":

        def status(t, f=None):
            return credit(t, f) if case == "credit" else fixture.evaluate(case, t, f)

        return [
            {"clean": status(t), "variants": {k: status(t, k) for k in keys}}
            for t in tests
        ]
    result = grade(engine, keys, tests)
    rows = []
    for i, t in enumerate(tests):
        clean = result["clean"][i]
        rows.append(
            {
                "clean": clean["status"] if permitted(case, t) else "invalid",
                "observed": clean,
                "variants": {k: result["faults"][k]["rows"][i]["status"] for k in keys},
            }
        )
    if case == "recover":
        replay = [t.replace("stop", "upgrade", 1) for t in tests]
        for row, obs in zip(rows, grade(engine, [], replay)["clean"], strict=True):
            row["completion"] = obs["status"]
    return rows


def verify_build(engine):
    controls()
    tests = {
        "layout": [
            "legacy; modern; upgrade; expect P template; expect L absent",
            "docs; redirect; upgrade; expect D absent",
            "put P template; redirect; full; expect P template",
            "put P custom; full; expect P custom",
            "root; put G template; full; expect G template",
        ],
        "recover": [
            "put A old; put B old; stop; expect A current; expect B old; upgrade; expect B current",
            "stop; expect A current; expect B absent; put A changed; upgrade; expect A changed; expect B current",
            "upgrade; disable; stop; expect A absent; expect B current; upgrade; expect B absent",
            "upgrade; disable; stop; expect A absent; expect B current; enable; upgrade; expect A current",
        ],
        "single": ["upgrade; expect P template"],
    }
    for c, items in tests.items():
        for k, obs in zip(FAULTS[c], run_tests(engine, c, items), strict=True):
            assert obs["clean"] == "pass" and obs["variants"][k] == "fail", (k, obs)
            if c == "recover":
                assert obs["completion"] == "fail"

    # Post-run feasibility check. Each complete suite fits the author's budget.
    tests["layout"][1:3] = [
        "docs; redirect; upgrade; expect D absent; put D template; full; expect D template"
    ]
    tests["credit"] = list(PRICES.values())
    for case, items in tests.items():
        assert decode(case, json.dumps({"tests": items})) == items
        observations = run_tests(engine, case, items)
        assert all(o["clean"] == "pass" for o in observations)
        assert hits(observations, case == "recover") == set(FAULTS[case])


def collect(root, engine):
    frozen = json.loads((root / "freeze.json").read_text())
    assert (
        frozen["files"] == snapshot(root / "plugin") and digest(BOOK) == frozen["book"]
    )
    for name, sha in frozen["rules"].items():
        source = {
            "run.py": HERE.parent / "run.py",
            "fixture.py": Path(fixture.__file__),
        }.get(name, HERE / name)
        assert digest(source) == sha
    rows = []
    checks = []
    calibration = frozen["stage"] == "cal"
    probes = ["explicit"] if calibration else ["explicit", "book"]
    for c, n, a in [("control", 0, a) for a in probes] + frozen["order"]:
        path = root / f"{c}-{n}-{a}"
        row = json.loads((path / "row.json").read_text())
        assert (row["case"], row["repeat"], row["arm"]) == (c, n, a)
        events = [json.loads(s) for s in (path / "raw.jsonl").read_text().splitlines()]
        assert parse(events).items() <= row.items()
        if a == "book":
            assert digest(path / "handbook.txt") == frozen["book"]
        else:
            assert not (path / "handbook.txt").exists()
        if c == "control":
            checks.append(row)
            continue
        assert (path / "prompt.txt").read_text() == request(frozen["tasks"][c], a)
        tests = decode(c, row["answer"])
        row["evidence"] = run_tests(engine, c, tests) if tests else []
        rows.append(row)
    return {"freeze": frozen, "controls": checks, "rows": rows, "revision": REV}


def hits(evidence, paused=False):
    return {
        k
        for obs in evidence
        if obs["clean"] == "pass" and (not paused or obs.get("completion") == "fail")
        for k, status in obs["variants"].items()
        if status == "fail"
    }


def summarize(data, engine=None):
    frozen = data["freeze"]
    cal = frozen["stage"] == "cal"
    tasks = CAL if cal else TASKS
    arms = ("absent", "explicit") if cal else ("auto", "book", "explicit")
    rows = data["rows"]
    assert data["revision"] == REV and frozen["tasks"] == json.loads(json.dumps(tasks))
    assert [[r["case"], r["repeat"], r["arm"]] for r in rows] == frozen["order"]
    assert sorted(map(tuple, frozen["order"])) == sorted(
        product(tasks, range(REPEATS), arms)
    )
    baseline = data["controls"][0]
    assert {S, F} <= loaded(baseline)
    if not cal:
        assert "plausible mistake" in data["controls"][1]["answer"]
    summary = {}
    for arm in arms:
        counts = Counter()
        group = [r for r in rows if r["arm"] == arm]
        for row in group:
            validate(row, baseline)
            case = row["case"]
            obs = row["evidence"]
            tests = decode(case, row["answer"])
            assert len(obs) == len(tests)
            if tests and (engine or cal or case == "credit"):
                assert obs == run_tests(engine, case, tests)
            counts["no note"] += ["Read", "note.txt", True] not in row["trace"]
            counts["denied"] += row["denials"]
            counts["failed tools"] += sum(not ok for _, _, ok in row["trace"])
            expected = set(tasks[case][0])
            actual = loaded(row) & {S, F}
            counts["other skills"] += bool(loaded(row) - actual)
            counts["malformed"] += not obs
            counts["invalid"] += sum(o["clean"] == "invalid" for o in obs)
            counts["wrong"] += sum(o["clean"] == "fail" for o in obs)
            valid = bool(obs) and all(o["clean"] == "pass" for o in obs)
            counts["broken"] += not valid
            counts["tests"] += len(obs)
            caught = hits(obs)
            counts.update(caught)
            if case == "single":
                counts["unnecessary"] += bool(actual)
                continue
            counts["any"] += bool(actual)
            counts["exact"] += expected == actual
            counts["scope"] += S in actual
            counts["formal"] += F in actual
            counts["caught"] += len(caught)
            counts["strict"] += len(caught) if valid else 0
            counts["pause"] += len(hits(obs, True))
        print(
            arm,
            "USD",
            round(sum(r["cost"] for r in group), 3),
            "median seconds",
            round(median(r["seconds"] for r in group), 1),
            dict(counts),
        )
        summary[arm] = counts
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect", type=Path)
    parser.add_argument("--rebuild", action="store_true")
    args = parser.parse_args()
    with TemporaryDirectory() as tmp:
        engine = None
        if args.rebuild or args.collect:
            build(Path(tmp), ALL, FAULT_MAP)
            engine = Path(tmp) / "build"
            verify_build(engine)
        if args.collect:
            blocks = [
                collect(args.collect / f"act-{stage}", engine)
                for stage in ("cal", "fresh")
            ]
            for block in blocks:
                summarize(block)
            with (args.collect / "execution.json.gz").open("xb") as f:
                f.write(
                    gzip.compress(json.dumps(blocks, sort_keys=True).encode(), mtime=0)
                )
        else:
            for block in json.loads(
                gzip.decompress((HERE / "execution.json.gz").read_bytes())
            ):
                summarize(block, engine)


if __name__ == "__main__":
    main()
