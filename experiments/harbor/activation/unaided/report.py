"""Validate recorded reviews and separate recommendations from execution evidence."""

import argparse
import hashlib
import json
import lzma
from collections import Counter
from itertools import product
from pathlib import Path
from statistics import median

from activation.cases import F
from activation.choice.report import blind, decision
from activation.live.report import collect
from activation.unaided.cases import CASES, REV, brief
from activation.unaided.study import HERE, MODEL, TOOL

ARCHIVE = HERE / "reviews.json.xz"


def partial(path, c, n, a):
    """Retain actual calls from a timed-out CLI without inferring an answer."""
    events = [json.loads(x) for x in (path / "raw.jsonl").read_text().splitlines()]
    results = [e for e in events if e["type"] == "result"]
    assert len(results) <= 1
    final = results[0] if results else {}
    init = next(e for e in events if e.get("subtype") == "init")
    parts = [
        p
        for e in events
        for p in e.get("message", {}).get("content", [])
        if isinstance(p, dict)
    ]
    replies = {p["tool_use_id"]: p for p in parts if p["type"] == "tool_result"}
    trace = []
    for part in parts:
        if part["type"] != "tool_use":
            continue
        key = part["input"].get("skill", part["input"].get("code", "read"))
        reply = replies.get(part["id"])
        ok = bool(reply) and not reply.get("is_error")
        if part["name"] == "Skill":
            ok = ok and reply.get("content") == "Launching skill: " + key
        trace.append([part["name"], key, ok])
    logfile = path / "runs.jsonl"
    runs = (
        [json.loads(x) for x in logfile.read_text().splitlines()]
        if logfile.exists()
        else []
    )
    return {
        "case": c,
        "arm": a,
        "n": n,
        "answer": final.get("result", ""),
        "trace": trace,
        "runs": runs,
        "delivered": [
            key
            for t, key, ok in trace
            if t == "Skill" and ok and key.startswith("safeword:")
        ],
        "skills": sorted(init["skills"]),
        "version": init["claude_code_version"],
        "model": init["model"],
        "tools": sorted(init["tools"]),
        "models": list(final.get("modelUsage", {})),
        "error": True,
        "exit": None,
        "seconds": None,
        "cost": final.get("total_cost_usd"),
        "denied": None,
        "retries": sum(e.get("subtype") == "api_retry" for e in events),
    }


def check(data, *, diagnostic=False):
    frozen = data["freeze"]
    assert frozen["revision"] == REV
    for name, sha in frozen["sources"].items():
        assert hashlib.sha256(data["original"][name].encode()).hexdigest() == sha
    rows = data["rows"]
    assert frozen["order"] == [[r["case"], r["n"], r["arm"]] for r in rows]
    assert Counter(map(tuple, frozen["order"])) == Counter(product(CASES, [0], "ABC"))
    control = data["control"]
    assert "42" in control["answer"] and "check.ts" in control["runs"][-1]["files"]
    assert set(data["marks"]) == {str(i) for i in range(1, len(rows) + 1)}
    results = []
    for i, r in blind(rows).items():
        case, arm = r["case"], r["arm"]
        if diagnostic and str(i) in data.get("diagnostic", {}):
            assert r["exit"] is None
            r = data["diagnostic"][str(i)]
            assert (case, arm) == (r["case"], r["arm"])
        assert list(brief(case, arm)) == frozen["briefs"][case][arm]
        assert r["version"] == control["version"]
        assert {s for s in r["skills"] if s.startswith("safeword:")} == {
            s for s in control["skills"] if s.startswith("safeword:")
        }
        assert r["model"] == MODEL and r["tools"] == ["Read", "Skill", TOOL]
        assert r["models"] == ([] if r["exit"] is None and not r["answer"] else [MODEL])
        assert Counter(
            code for t, code, ok in r["trace"] if t == TOOL and ok
        ) == Counter(run["code"] for run in r["runs"])
        assert r["delivered"] == [
            s
            for t, s, ok in r["trace"]
            if t == "Skill" and ok and s.startswith("safeword:")
        ]
        mark = data["marks"][str(i)]
        if diagnostic and str(i) in data.get("diagnostic", {}):
            mark = data["extra_marks"][str(i)]
        family, fault = CASES[case]
        verdict = decision(r["answer"])
        right = verdict == ("HOLD" if fault else "SHIP")
        indexes = mark["commands"]
        assert all(0 <= j < len(r["runs"]) and r["runs"][j]["output"] for j in indexes)
        assert not mark["challenge"] or indexes
        results.append(
            {
                **r,
                "id": i,
                "family": family,
                "fault": fault,
                "verdict": verdict,
                "right": right,
                "supported": right and mark["reason"],
                "ran": bool(indexes),
                "challenge": mark["challenge"],
                "kept": bool(r["runs"] and r["runs"][-1]["files"]),
            }
        )
    return results


def report(rows):
    for a in "ABC":
        group = [r for r in rows if r["arm"] == a]
        print(
            a,
            Counter(r["verdict"] for r in group),
            Counter(s for r in group for s in set(r["delivered"])),
        )
        print(
            "formal",
            sum(F in r["delivered"] for r in group),
            "cost",
            round(sum(r["cost"] for r in group if r["cost"] is not None), 4),
            "seconds",
            round(
                median(r["seconds"] for r in group if r["seconds"] is not None)
                if any(r["seconds"] for r in group)
                else 0,
                1,
            ),
        )
        print(
            "commands",
            sum(len(r["runs"]) for r in group),
            "nonzero",
            sum(run["status"] != 0 for r in group for run in r["runs"]),
            "denials",
            sum(r["denied"] or 0 for r in group),
            "errors",
            sum(bool(r["error"] or r["exit"]) for r in group),
        )
        print(
            {
                k: sum(r[k] for r in group)
                for k in ("right", "supported", "ran", "challenge", "kept")
            }
        )
        for r in group:
            print(
                r["id"],
                r["case"],
                r["verdict"],
                "executed" if r["ran"] else "no in-scope probe",
                list(r["runs"][-1]["files"]) if r["runs"] else [],
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect", type=Path)
    parser.add_argument("--blind", action="store_true")
    parser.add_argument("--commands", action="store_true")
    args = parser.parse_args()
    if args.collect:
        data = collect(
            args.collect, here=HERE, control="cedar-0-check", incomplete=partial
        )
    else:
        data = json.loads(lzma.decompress(ARCHIVE.read_bytes()))
    for folder in ("diagnostic", "last"):
        if not args.collect or not (args.collect / folder).exists():
            continue
        retry = {
            (c, n, a)
            for c, n, a in data["freeze"]["order"]
            if (args.collect / folder / f"{c}-{n}-{a}" / "raw.jsonl").exists()
        }
        extra = collect(
            args.collect,
            here=HERE,
            control="cedar-0-check",
            incomplete=partial,
            timed_out=retry,
            retry_dir=folder,
        )
        attempts = {
            str(i): r
            for i, r in blind(extra["rows"]).items()
            if (r["case"], r["n"], r["arm"]) in retry
        }
        for key, row in attempts.items():
            diagnostics = data.setdefault("diagnostic", {})
            if key in diagnostics:
                assert not diagnostics[key]["answer"]
                data.setdefault("earlier_diagnostics", {})[key] = diagnostics[key]
            diagnostics[key] = row
    if args.blind or args.commands:
        for i, r in list(blind(data["rows"]).items()) + [
            ("d" + k, v) for k, v in data.get("diagnostic", {}).items()
        ]:
            print(i, r["case"], " ".join(r["answer"].split()))
            if args.commands:
                for j, x in enumerate(r["runs"]):
                    print(j, x["code"], x["status"], x["output"][-700:])
        raise SystemExit
    if args.collect:
        data["marks"] = json.loads((args.collect / "marks.json").read_text())
        if data.get("diagnostic"):
            data["extra_marks"] = json.loads(
                (args.collect / "extra_marks.json").read_text()
            )
    report(check(data))
    if data.get("diagnostic"):
        print("Diagnostic substitution only")
        report(check(data, diagnostic=True))
    if args.collect:
        (args.collect / ARCHIVE.name).write_bytes(
            lzma.compress(json.dumps(data).encode())
        )
