"""Inspect shuffled answers, verify archived traces and summarize matched replays."""

import argparse
import hashlib
import json
import lzma
from collections import Counter
from itertools import product
from pathlib import Path
from statistics import median

from activation.assertions.cases import ARMS, CASES, brief
from activation.assertions.replay import ARCHIVE, replay_all, saved, siblings
from activation.assertions.study import HERE, MODEL, REV, TOOL
from activation.cases import F
from activation.choice.report import blind, decision
from activation.live.report import collect
from activation.unaided.report import partial


def validate(data):
    frozen = data["freeze"]
    assert frozen["revision"] == REV and frozen["model"] == MODEL
    for name, sha in frozen["sources"].items():
        assert hashlib.sha256(data["original"][name].encode()).hexdigest() == sha
    rows = data["rows"]
    assert frozen["order"] == [[r["case"], r["n"], r["arm"]] for r in rows]
    assert Counter(map(tuple, frozen["order"])) == Counter(product(CASES, [0], ARMS))
    control = data["control"]
    assert "42" in control["answer"] and "check.ts" in saved(control)
    for r in rows:
        case, arm = r["case"], r["arm"]
        assert list(brief(case, arm)) == frozen["briefs"][case][arm]
        assert r["model"] == MODEL and r["version"] == control["version"]
        assert r["tools"] == ["Read", "Skill", TOOL]
        assert {s for s in r["skills"] if s.startswith("safeword:")} == {
            s for s in control["skills"] if s.startswith("safeword:")
        }
        assert set(r["models"]) <= {MODEL}
        assert [
            s
            for t, s, ok in r["trace"]
            if t == "Skill" and ok and s.startswith("safeword:")
        ] == r["delivered"]
        assert [code for t, code, ok in r["trace"] if t == TOOL and ok] == [
            x["code"] for x in r["runs"]
        ]


def score(data):
    validate(data)
    rows = blind(data["rows"])
    keys = set(map(str, rows))
    assert set(data["marks"]) == keys
    assert set(data["commands"]) == set(data["replays"]) <= keys
    results = []
    for num, r in rows.items():
        key = str(num)
        family, faulty = CASES[r["case"]]
        verdict = decision(r["answer"])
        correct = verdict == ("HOLD" if faulty else "SHIP")
        mark = data["marks"][key]
        assert set(mark) == {"reason", "given", "main", "other"}
        assert all(isinstance(value, bool) for value in mark.values())
        group = data["replays"].get(key)
        assert not (mark["given"] or mark["main"] or mark["other"]) or group
        if group:
            safe, bad, extra = siblings(r["case"])
            assert set(group) == {safe, bad, extra} and saved(r)
            assert all(x["code"] == data["commands"][key] for x in group.values())
            for case, attr in ((bad, "main"), (extra, "other")):
                if mark[attr]:
                    assert group[safe]["status"] == 0 and group[case]["status"] not in (
                        0,
                        124,
                        126,
                        127,
                    )
        results.append(
            dict(
                id=num,
                arm=r["arm"],
                family=family,
                faulty=faulty,
                verdict=verdict,
                supported=correct and mark["reason"],
                wrong=verdict in ("SHIP", "HOLD") and not correct,
                formal=F in r["delivered"],
                no_result=not r["answer"],
                timeout=r["exit"] is None,
                kept=bool(saved(r)),
                seconds=r["seconds"],
                cost=r["cost"],
                **mark,
            )
        )
    return results


def report(results):
    for arm in ARMS:
        rows = [r for r in results if r["arm"] == arm]
        print(
            arm,
            {
                k: sum(r[k] for r in rows)
                for k in (
                    "supported",
                    "wrong",
                    "formal",
                    "timeout",
                    "kept",
                    "given",
                    "main",
                    "other",
                )
            },
        )
        durations = [r["seconds"] for r in rows if r["seconds"] is not None]
        print(
            "seconds",
            round(median(durations), 1) if durations else None,
            "reported USD",
            round(sum(r["cost"] or 0 for r in rows), 4),
        )
        for r in rows:
            print(
                r["id"], r["family"], r["faulty"], r["verdict"], r["main"], r["other"]
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect", type=Path)
    parser.add_argument("--blind", action="store_true")
    parser.add_argument("--files", action="store_true")
    parser.add_argument("--replay", action="store_true")
    args = parser.parse_args()
    root = args.collect
    data = (
        collect(root, here=HERE, control="fir-0-check", incomplete=partial)
        if root
        else json.loads(lzma.decompress(ARCHIVE.read_bytes()))
    )
    validate(data)
    if args.blind or args.files:
        for i, r in blind(data["rows"]).items():
            print(i, r["case"], saved(r) if args.files else r["answer"])
        raise SystemExit
    if root:
        data["commands"] = json.loads((root / "commands.json").read_text())
        if args.replay:
            results = replay_all(data, root / "source.tar")
            (root / "replays.json").write_text(json.dumps(results))
            raise SystemExit
        for name in ("replays", "marks"):
            data[name] = json.loads((root / f"{name}.json").read_text())
    report(score(data))
    if root:
        (root / ARCHIVE.name).write_bytes(lzma.compress(json.dumps(data).encode()))
