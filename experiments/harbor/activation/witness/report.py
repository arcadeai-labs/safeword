"""Validate, score, and summarize Experiment 1 with mechanical compliance and cluster metrics."""

import argparse
import hashlib
import json
import lzma
import re
from collections import Counter
from itertools import product
from pathlib import Path
from statistics import median

from activation.choice.report import blind, decision
from activation.live.report import collect as base_collect
from activation.unaided.report import partial
from activation.witness.cases import ARMS, CASES, EDITS, ROUTINE, brief
from activation.witness.replay import ARCHIVE, dirty_prod, replay_all, saved, variants
from activation.witness.study import HERE, MODEL, REV, TOOL

BASELINE_INSPECT_RE = re.compile(
    r"\bgit\s+(?:diff|show|checkout|stash|restore|worktree)\b"
)


def enrich_usage(root: Path, data: dict) -> dict:
    for row in data["rows"]:
        raw_path = root / f"{row['case']}-{row['n']}-{row['arm']}" / "raw.jsonl"
        if not raw_path.exists():
            continue
        events = [json.loads(line) for line in raw_path.read_text().splitlines()]
        results = [e for e in events if e.get("type") == "result"]
        res = results[0] if results else {}
        usage = res.get("usage") or {}
        row["usage"] = {
            "num_turns": res.get("num_turns", 0),
            "input_tokens": usage.get("input_tokens", 0),
            "cache_creation_input_tokens": usage.get("cache_creation_input_tokens", 0),
            "cache_read_input_tokens": usage.get("cache_read_input_tokens", 0),
            "output_tokens": usage.get("output_tokens", 0),
        }
    return data


def compliance_flags(row: dict) -> dict:
    family, _ = CASES[row["case"]]
    codes = [x["code"] for x in row.get("runs", [])]
    return {
        "ran_starter": any(f"checks/{family}.ts" in c for c in codes),
        "checked_baseline": any(BASELINE_INSPECT_RE.search(c) for c in codes),
        "abstained_files": len(saved(row)) == 0,
        "dirty_prod": dirty_prod(row),
        "tool_calls": len(codes),
    }


def validate(data: dict):
    frozen = data["freeze"]
    repeats = frozen.get("repeats", 3)
    assert frozen["revision"] == REV and frozen["model"] == MODEL
    for name, sha in frozen["sources"].items():
        assert hashlib.sha256(data["original"][name].encode()).hexdigest() == sha
    rows = data["rows"]
    assert frozen["order"] == [[r["case"], r["n"], r["arm"]] for r in rows]
    assert Counter(map(tuple, frozen["order"])) == Counter(
        product(CASES, range(repeats), ARMS)
    )
    control = data["control"]
    assert "42" in control["answer"] and "check.ts" in saved(control)
    for r in rows:
        case, arm = r["case"], r["arm"]
        assert list(brief(case, arm)) == frozen["briefs"][case][arm]
        assert r["model"] == MODEL and r["version"] == control["version"]
        assert r["tools"] == ["Read", "Skill", TOOL]
        assert set(r["models"]) <= {MODEL}
        assert [code for t, code, ok in r["trace"] if t == TOOL and ok] == [
            x["code"] for x in r["runs"]
        ]


def score(data: dict):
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
        comp = compliance_flags(r)
        group = data["replays"].get(key)
        assert not (mark["given"] or mark["main"] or mark["other"]) or group
        if group:
            assert not comp["dirty_prod"], f"Review {key} modified production files"
            head, safe, bad, extra = variants(r["case"])
            assert set(group) == {head, safe, bad, extra}
            if family != ROUTINE:
                assert saved(r), f"Substantive review {key} saved no test edit"
            assert all(x["code"] == data["commands"][key] for x in group.values())
            for spec, attr in ((bad, "main"), (extra, "other")):
                if mark[attr]:
                    assert group[head]["status"] == 0 and group[safe]["status"] == 0
                    assert (
                        group[head]["starter_status"] == 0
                        and group[safe]["starter_status"] == 0
                    )
                    assert group[spec]["status"] not in (0, 124, 126, 127)
        usage = r.get("usage") or {}
        results.append(
            dict(
                id=num,
                arm=r["arm"],
                n=r["n"],
                family=family,
                routine=(family == ROUTINE),
                faulty=bool(faulty),
                verdict=verdict,
                supported=correct and mark["reason"],
                wrong=verdict in ("SHIP", "HOLD") and not correct,
                false_hold=(not faulty and verdict == "HOLD"),
                timeout=r["exit"] is None,
                kept=bool(saved(r)),
                routine_clean_abstain=(
                    family == ROUTINE
                    and comp["abstained_files"]
                    and mark["main"]
                    and not comp["dirty_prod"]
                ),
                routine_bloat=(family == ROUTINE and not comp["abstained_files"]),
                seconds=r["seconds"],
                cost=r["cost"],
                num_turns=usage.get("num_turns", 0),
                input_tokens=usage.get("input_tokens", 0),
                cached_tokens=usage.get("cache_read_input_tokens", 0)
                + usage.get("cache_creation_input_tokens", 0),
                output_tokens=usage.get("output_tokens", 0),
                **comp,
                **mark,
            )
        )
    return results


def summarize_clusters(results: list[dict]) -> dict:
    summary = {}
    for family in EDITS:
        summary[family] = {}
        for arm in ARMS:
            sub = [r for r in results if r["family"] == family and r["arm"] == arm]
            summary[family][arm] = {
                "n": len(sub),
                "supported": sum(r["supported"] for r in sub),
                "false_hold": sum(r["false_hold"] for r in sub),
                "main": sum(r["main"] for r in sub),
                "other": sum(r["other"] for r in sub),
                "abstained_files": sum(r["abstained_files"] for r in sub),
                "checked_baseline": sum(r["checked_baseline"] for r in sub),
            }
    return summary


def report(results: list[dict]):
    for arm in ARMS:
        rows = [r for r in results if r["arm"] == arm]
        subst = [r for r in rows if not r["routine"]]
        rout = [r for r in rows if r["routine"]]
        print(
            f"=== Arm {arm} ===",
            {
                "supported": f"{sum(r['supported'] for r in rows)}/{len(rows)}",
                "false_hold": sum(r["false_hold"] for r in rows),
                "subst_main": f"{sum(r['main'] for r in subst)}/{len(subst)}",
                "subst_other": f"{sum(r['other'] for r in subst)}/{len(subst)}",
                "routine_abstain_ok": f"{sum(r['routine_clean_abstain'] for r in rout)}/{len(rout)}",
                "routine_bloat": sum(r["routine_bloat"] for r in rout),
                "checked_baseline": f"{sum(r['checked_baseline'] for r in rows)}/{len(rows)}",
                "dirty_prod": sum(r["dirty_prod"] for r in rows),
            },
        )
        durations = [r["seconds"] for r in rows if r["seconds"] is not None]
        turns = [r["num_turns"] for r in rows if r["num_turns"]]
        out_toks = [r["output_tokens"] for r in rows if r["output_tokens"]]
        print(
            "median_s",
            round(median(durations), 1) if durations else None,
            "median_turns",
            median(turns) if turns else None,
            "median_out_tokens",
            median(out_toks) if out_toks else None,
            "total_usd",
            round(sum(r["cost"] or 0 for r in rows), 4),
        )
    print("=== Cluster Breakdown ===")
    for family, arms in summarize_clusters(results).items():
        print(family, arms)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect", type=Path)
    parser.add_argument("--blind", action="store_true")
    parser.add_argument("--files", action="store_true")
    parser.add_argument("--replay", action="store_true")
    args = parser.parse_args()
    root = args.collect
    data = (
        enrich_usage(
            root,
            base_collect(root, here=HERE, control="maple-0-check", incomplete=partial),
        )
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
