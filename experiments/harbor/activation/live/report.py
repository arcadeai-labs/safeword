"""Validate the recorded comparison or rerun captured checker scripts offline."""

import argparse
import hashlib
import json
import lzma
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from itertools import product
from pathlib import Path
from statistics import median

from activation.cases import F
from activation.live.cases import DEBUG, TASKS, inputs, table
from activation.live.runner import execute
from activation.live.score import grade
from activation.live.study import CONTROLS, HERE, MODEL, TOOL
from activation.run import session_result, snapshot

ARCHIVE = HERE / "live.json.xz"


def collect(
    root,
    *,
    here=HERE,
    control="control-0-check",
    timed_out=None,
    incomplete=None,
    retry_dir="diagnostic",
):
    freeze = json.loads((root / "freeze.json").read_text())
    assert freeze["files"] == snapshot(root / "plugin")
    rows = []
    for c, n, a in freeze["order"]:
        path = root / f"{c}-{n}-{a}"
        if timed_out and (c, n, a) in timed_out:
            path = root / retry_dir / path.name
        if incomplete and not (path / "row.json").exists():
            rows.append(incomplete(path, c, n, a))
            continue
        row = json.loads((path / "row.json").read_text())
        events = [json.loads(x) for x in (path / "raw.jsonl").read_text().splitlines()]
        final = session_result(events)
        assert (
            final.get("result", "") == row["answer"]
            and row["cost"] == final["total_cost_usd"]
        )
        calls = [
            p
            for e in events
            if e["type"] == "assistant"
            for p in e["message"]["content"]
            if p["type"] == "tool_use"
        ]
        assert [x["name"] for x in calls] == [t[0] for t in row["trace"]]
        for p, t in zip(calls, row["trace"], strict=True):
            if p["name"] == "Skill":
                assert p["input"]["skill"] == t[1]
        bodies = [
            part["text"]
            for event in events
            if event["type"] == "user"
            for part in event["message"]["content"]
            if isinstance(part, dict)
            and part.get("text", "").startswith("Base directory for this skill:")
        ]
        row["delivered"] = []
        for tool, name, ok in row["trace"]:
            if tool == "Skill" and ok and name.startswith("safeword:"):
                skill = name.split(":")[1]
                source = (
                    (root / "plugin" / "skills" / skill / "SKILL.md")
                    .read_text()
                    .split("---", 2)[2]
                    .strip()
                )
                assert any(source in b for b in bodies)
                row["delivered"].append(name)
        rows.append(row)
    return {
        "freeze": freeze,
        "original": {s: (here / s).read_text() for s in freeze["sources"]},
        "control": json.loads((root / control / "row.json").read_text()),
        "rows": rows,
    }


def check(data, replay=False):
    frozen = data["freeze"]
    for source, sha in frozen["sources"].items():
        assert hashlib.sha256(data["original"][source].encode()).hexdigest() == sha
    rows = data["rows"]
    assert frozen["order"] == [[r["case"], r["n"], r["arm"]] for r in rows]
    assert Counter(map(tuple, frozen["order"])) == Counter(
        product(TASKS, range(3), "ABC")
    )
    control = data["control"]
    assert control["answer"].strip() == "17" and ["Skill", F, True] in control["trace"]
    assert control["runs"][0]["seen"] == ["go"]
    tables = {c: table(c) for c in TASKS}
    checks = []
    scores = []
    for r in rows:
        case, arm = r["case"], r["arm"]
        assert frozen["briefs"][case][arm] == list(inputs(case, arm))
        assert r["version"] == control["version"] and r["skills"] == control["skills"]
        assert r["model"] == MODEL and r["tools"] == ["Read", "Skill", TOOL]
        assert r["models"] == [MODEL]
        assert Counter(code for t, code, _ in r["trace"] if t == TOOL) == Counter(
            run["code"] for run in r["runs"]
        )
        assert r["delivered"] == [
            name
            for t, name, ok in r["trace"]
            if t == "Skill" and ok and name.startswith("safeword:")
        ]
        for run in r["runs"]:
            checks.append((case, run))
        scores.append({**r, **grade(r, tables[case])})

    def repeat(item):
        case, run = item
        outcome = execute(tables[case], run["code"])
        assert outcome["ok"] == run["ok"] and outcome["seen"] == run["seen"], (
            case,
            run["code"],
        )
        return outcome["output"] == run["output"]

    if replay:
        with ThreadPoolExecutor(max_workers=3) as pool:
            matches = list(pool.map(repeat, checks))
        print(
            "Reproduced calls and statuses",
            len(matches),
            "identical stdout",
            sum(matches),
        )
    return scores


def report(rows):
    for arm in "ABC":
        group = [r for r in rows if r["arm"] == arm]
        print(
            arm,
            Counter(r["result"] for r in group),
            "exposed",
            sum(r["exposed"] for r in group),
        )
        print(
            "errors",
            sum(bool(r["exit"] or r["error"]) for r in group),
            "denials",
            sum(r["denied"] for r in group),
            "no execution",
            sum(not r["runs"] for r in group),
        )
        print(
            "scripts",
            sum(len(r["runs"]) for r in group),
            "errors",
            sum(not run["ok"] for r in group for run in r["runs"]),
            "cost",
            round(sum(r["cost"] for r in group), 4),
            "seconds",
            round(median(r["seconds"] for r in group), 1),
        )
        print(
            "median coverage",
            round(median(r["coverage"] for r in group), 4),
            "total distinct within sessions",
            sum(r["seen"] for r in group),
        )
        for flow in ["debug", "refactor"]:
            subset = [r for r in group if (r["case"] in DEBUG) == (flow == "debug")]
            print(
                flow,
                Counter(
                    name
                    for r in subset
                    for name in {x for t, x, ok in r["trace"] if t == "Skill" and ok}
                ),
            )
        for c in TASKS:
            tasks = [r for r in group if r["case"] == c]
            print(c, CONTROLS[c][0], [(r["n"], r["result"], r["seen"]) for r in tasks])
    for r in rows:
        if r["result"] not in ("hit", "clean"):
            print(r["case"], r["n"], r["arm"], r["answer"][:400])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect", type=Path)
    parser.add_argument("--replay", action="store_true")
    args = parser.parse_args()
    data = (
        collect(args.collect)
        if args.collect
        else json.loads(lzma.decompress(ARCHIVE.read_bytes()))
    )
    rows = check(data, args.replay)
    report(rows)
    if args.collect:
        (args.collect / ARCHIVE.name).write_bytes(
            lzma.compress(json.dumps(data, separators=(",", ":")).encode())
        )
