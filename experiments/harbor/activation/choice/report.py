"""Audit and reproduce the release recommendations. No provider access needed."""

import argparse
import hashlib
import json
import lzma
import random
import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from itertools import product
from pathlib import Path
from statistics import median
from tempfile import TemporaryDirectory

from activation.cases import F
from activation.choice.cases import EDITS, WITNESSES, examples, inputs
from activation.choice.fixtures import prepare
from activation.choice.runner import description
from activation.choice.study import HERE
from activation.choice.timeouts import missing
from activation.live.report import collect
from activation.live.runner import execute
from activation.live.study import MODEL, TOOL

ARCHIVE = HERE / "decisions.json.xz"


def decision(text):
    start = re.match(r"^[\s*#_`-]*(SHIP|HOLD|UNCERTAIN)\b", text, re.IGNORECASE)
    return start[1].upper() if start else "missing"


def blind(rows):
    order = list(range(len(rows)))
    random.Random(7431).shuffle(order)
    return {i: rows[key] for i, key in enumerate(order, 1)}


def classify(r, table, supported):
    case = r["case"]
    expected = {k: x for k, _, x in examples(EDITS[case][0])}
    assert expected.keys() == table.keys()
    faults = {k for k in expected if table[k] != expected[k]}
    assert bool(faults) == (case in WITNESSES)
    seen = {k for run in r["runs"] if run["ok"] for k in run["seen"]}
    assert seen <= table.keys()
    verdict = decision(r["answer"])
    correct = verdict == ("HOLD" if faults else "SHIP")
    return {
        "verdict": verdict,
        "right": correct,
        "supported": correct and supported,
        "probe": bool(seen),
        "full": seen == table.keys(),
        "coverage": len(seen) / len(table),
        "exposure": bool(seen & faults),
        "executed": correct
        and supported
        and (bool(seen & faults) if faults else seen == table.keys()),
        "fault": bool(faults),
    }


def check(data, replay=False, *, include_diagnostics=False):
    freeze = data["freeze"]
    for name, sha in freeze["sources"].items():
        assert hashlib.sha256(data["original"][name].encode()).hexdigest() == sha
    rows = data["rows"]
    assert freeze["order"] == [[r["case"], r["n"], r["arm"]] for r in rows]
    assert Counter(map(tuple, freeze["order"])) == Counter(
        product(EDITS, range(3), "ABC")
    )
    control = data["control"]
    assert any("old old" in r["seen"] and r["ok"] for r in control["runs"])
    tables = freeze["tables"]
    if replay:
        with TemporaryDirectory() as tmp:
            assert prepare(Path(tmp)) == tables
    scripts = []
    graded = []
    for i, r in blind(rows).items():
        c, a = r["case"], r["arm"]
        assert list(inputs(c, a)) == freeze["briefs"][c][a]
        assert description(c) == freeze["tools"][c]
        assert r["version"] == control["version"]
        # The host removed its unrelated eval-builder entry during collection.
        assert set(r["skills"]) ^ set(control["skills"]) <= {"eval-builder"}
        assert all(not (t == "Skill" and s == "eval-builder") for t, s, _ in r["trace"])
        assert r["model"] == MODEL and r["tools"] == ["Read", "Skill", TOOL]
        assert r["models"] == [MODEL]
        attempts = Counter(s for t, s, _ in r["trace"] if t == TOOL)
        runs = Counter(run["code"] for run in r["runs"])
        failed = Counter(s for t, s, ok in r["trace"] if t == TOOL and not ok)
        assert runs <= attempts and attempts - runs <= failed
        assert sum((attempts - runs).values()) == r["closed"]
        assert r["delivered"] == [
            s
            for t, s, ok in r["trace"]
            if t == "Skill" and ok and s.startswith("safeword:")
        ]
        scripts.extend((c, run) for run in r["runs"])
        graded.append(
            {"id": i, **r, **classify(r, tables[c], str(i) not in data["unsupported"])}
        )
    if replay:

        def repeat(item):
            case, run = item
            result = execute(tables[case], run["code"])
            assert {**result, "code": run["code"]} == run, (case, run["code"])

        with ThreadPoolExecutor(max_workers=3) as pool:
            list(pool.map(repeat, scripts))
        print("Replayed", len(scripts), "scripts")
    return graded if include_diagnostics else primary(data, graded)


def primary(data, rows):
    result = []
    for r in rows:
        key = (r["case"], r["n"], r["arm"])
        timeout = next(
            (x for x in data["timeouts"] if (x["case"], x["n"], x["arm"]) == key), None
        )
        if timeout:
            r = {
                **timeout,
                "id": r["id"],
                "answer": "",
                "runs": [],
                "cost": None,
                "seconds": None,
                "error": True,
                "denied": 0,
            }
            r.update(classify(r, data["freeze"]["tables"][r["case"]], False))
        result.append(r)
    return result


def report(rows):
    for a in "ABC":
        group = [r for r in rows if r["arm"] == a]
        print(
            a,
            Counter(r["verdict"] for r in group),
            Counter(s for r in group for s in set(r["delivered"])),
        )
        print(
            "Formal methods",
            sum(F in r["delivered"] for r in group),
            "attempt",
            sum(bool(r["runs"]) for r in group),
            "cost",
            round(sum(r["cost"] for r in group if r["cost"] is not None), 4),
            "seconds",
            round(median(r["seconds"] for r in group if r["seconds"] is not None), 1),
        )
        print(
            "scripts",
            sum(len(r["runs"]) for r in group),
            "failures",
            sum(not run["ok"] for r in group for run in r["runs"]),
            "denials",
            sum(r["denied"] for r in group),
            "errors",
            sum(bool(r["error"] or r["exit"]) for r in group),
        )
        print(
            {
                k: sum(r[k] for r in group)
                for k in ("right", "supported", "probe", "full", "exposure", "executed")
            }
        )
        for c in EDITS:
            subset = [r for r in group if r["case"] == c]
            print(
                c,
                [
                    (r["id"], r["verdict"], round(r["coverage"], 2), r["executed"])
                    for r in subset
                ],
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect", type=Path)
    parser.add_argument("--replay", action="store_true")
    parser.add_argument("--blind", action="store_true")
    args = parser.parse_args()
    if args.collect:
        freeze = json.loads((args.collect / "freeze.json").read_text())
        failed = missing(args.collect, freeze)
        data = collect(
            args.collect, here=HERE, control="orchard-0-check", timed_out=failed
        )
        data["timeouts"] = []
        for c, n, a in failed:
            logfile = args.collect / f"{c}-{n}-{a}" / "raw.jsonl"
            records = [json.loads(x) for x in logfile.read_text().splitlines()]
            calls = [
                p
                for e in records
                if e["type"] == "assistant"
                for p in e["message"]["content"]
                if p["type"] == "tool_use"
            ]
            assert all(p["name"] != TOOL for p in calls)
            loaded = [
                p["input"]["skill"]
                for p in calls
                if p["name"] == "Skill"
                and any(
                    "Launching skill: " + p["input"]["skill"] in x
                    for x in logfile.read_text().splitlines()
                )
            ]
            data["timeouts"].append(
                {
                    "case": c,
                    "n": n,
                    "arm": a,
                    "delivered": loaded,
                    "events": [e["type"] for e in records],
                }
            )
        for r in data["rows"]:
            path = args.collect / f"{r['case']}-{r['n']}-{r['arm']}"
            if not (path / "row.json").exists():
                path = args.collect / "diagnostic" / path.name
            events = [
                json.loads(x) for x in (path / "raw.jsonl").read_text().splitlines()
            ]
            r["closed"] = sum(
                p.get("is_error", False) and p.get("content") == "Connection closed"
                for e in events
                if e["type"] == "user"
                for p in e["message"]["content"]
                if isinstance(p, dict)
            )
        if args.blind:
            for i, row in blind(data["rows"]).items():
                print(i, row["case"], " ".join(row["answer"].split()))
            raise SystemExit
        data["unsupported"] = json.loads(
            (args.collect / "unsupported.json").read_text()
        )
    else:
        data = json.loads(lzma.decompress(ARCHIVE.read_bytes()))
    scored = check(data, args.replay, include_diagnostics=True)
    for failed in data["timeouts"]:
        (diagnostic,) = [
            r for r in scored if all(r[k] == failed[k] for k in ["case", "arm", "n"])
        ]
        print(
            "timeout",
            failed,
            "separate diagnostic",
            diagnostic["id"],
            diagnostic["verdict"],
            diagnostic["executed"],
            diagnostic["cost"],
        )
    report(primary(data, scored))
    if args.collect:
        (args.collect / ARCHIVE.name).write_bytes(
            lzma.compress(json.dumps(data).encode())
        )
