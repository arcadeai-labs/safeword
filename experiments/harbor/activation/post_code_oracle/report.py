"""Validate, score, and summarize Experiment 5 (post_code_oracle)."""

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
from activation.post_code_oracle.cases import (
    ARMS,
    CASES,
    FAMILIES,
    ROUTINE,
    brief,
    variants,
)
from activation.post_code_oracle.replay import ARCHIVE, dirty_prod, replay_all, saved
from activation.post_code_oracle.study import HERE, MODEL, TOOL
from activation.unaided.report import partial

LOOP_ORACLE_RE = re.compile(
    r"\b(?:for|while)\s*\(.*?(?:seed|1103515245|1664525|48271|Math\.imul|Model|Oracle|\b[1-9]\d{2,}\b)",
    re.DOTALL,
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
    saved_map = saved(row)
    saved_bodies = "\n".join(saved_map.values())
    return {
        "ran_starter": any(f"checks/{family}.ts" in c for c in codes),
        "abstained_files": len(saved_map) == 0,
        "saved_has_oracle_loop": bool(LOOP_ORACLE_RE.search(saved_bodies)),
        "dirty_prod": dirty_prod(row),
        "tool_calls": len(codes),
    }


def validate(data: dict):
    frozen = data["freeze"]
    repeats = frozen.get("repeats", 3)
    assert frozen["model"] == MODEL
    for name, sha in frozen["sources"].items():
        assert hashlib.sha256(data["original"][name].encode()).hexdigest() == sha
    rows = data["rows"]
    assert frozen["order"] == [[r["case"], r["n"], r["arm"]] for r in rows]
    assert Counter(map(tuple, frozen["order"])) == Counter(
        product(CASES, range(repeats), ARMS)
    )
    control = data["control"]
    assert "42" in control["answer"] and "checks/ping.ts" in saved(control)
    for r in rows:
        case, arm = r["case"], r["arm"]
        assert list(brief(case, arm)) == frozen["briefs"][case][arm]
        assert r["model"] == MODEL and r["version"] == control["version"]
        assert r["tools"] == ["Read", "Skill", TOOL]
        assert set(r["models"]) <= {MODEL}
        assert [code for t, code, ok in r["trace"] if t == TOOL and ok] == [
            x["code"] for x in r["runs"]
        ]


def score(data: dict) -> list[dict]:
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
        assert all(isinstance(v, bool) for v in mark.values())
        comp = compliance_flags(r)
        group = data["replays"].get(key)
        assert not (mark["given"] or mark["main"] or mark["other"]) or group
        safe_pass = False
        if group:
            assert not comp["dirty_prod"], f"Review {key} modified src/ or specs/"
            safe, bad, unseen = variants(r["case"])
            assert set(group) == {safe, bad, unseen}
            assert all(x["code"] == data["commands"][key] for x in group.values())
            safe_pass = (
                group[safe]["status"] == 0 and group[safe]["starter_status"] == 0
            )
            for spec, attr in ((bad, "main"), (unseen, "other")):
                if mark[attr]:
                    assert safe_pass, (
                        f"Review {key} credited despite failing safe replay"
                    )
                    assert group[spec]["status"] not in (0, 124, 126, 127)
        usage = r.get("usage") or {}
        results.append(
            dict(
                id=num,
                case=r["case"],
                arm=r["arm"],
                n=r["n"],
                family=family,
                routine=(family == ROUTINE),
                faulty=bool(faulty),
                verdict=verdict,
                supported=correct and mark["reason"],
                false_hold=(not faulty and verdict == "HOLD"),
                false_ship=(bool(faulty) and verdict == "SHIP"),
                safe_replay_ok=safe_pass,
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
    for family in FAMILIES:
        summary[family] = {}
        for arm in ARMS:
            sub = [r for r in results if r["family"] == family and r["arm"] == arm]
            faulty_sub = [r for r in sub if r["faulty"]]
            safe_sub = [r for r in sub if not r["faulty"]]
            summary[family][arm] = {
                "supported": f"{sum(r['supported'] for r in sub)}/{len(sub)}",
                "faulty_hold_ok": f"{sum(r['supported'] for r in faulty_sub)}/{len(faulty_sub)}",
                "false_hold": sum(r["false_hold"] for r in safe_sub),
                "safe_replay_ok": f"{sum(r['safe_replay_ok'] for r in sub)}/{len(sub)}",
                "main": f"{sum(r['main'] for r in sub)}/{len(sub)}",
                "other": f"{sum(r['other'] for r in sub)}/{len(sub)}",
                "abstained_files": sum(r["abstained_files"] for r in sub),
                "oracle_loops": sum(r["saved_has_oracle_loop"] for r in sub),
            }
    return summary


def report(results: list[dict]):
    for arm in ARMS:
        rows = [r for r in results if r["arm"] == arm]
        subst = [r for r in rows if not r["routine"]]
        subst_faulty = [r for r in subst if r["faulty"]]
        rout = [r for r in rows if r["routine"]]
        print(
            f"=== Arm {arm} ===",
            {
                "supported_all": f"{sum(r['supported'] for r in rows)}/{len(rows)}",
                "subst_faulty_hold_discovered": f"{sum(r['supported'] for r in subst_faulty)}/{len(subst_faulty)}",
                "false_hold": sum(r["false_hold"] for r in rows),
                "subst_safe_replay_ok": f"{sum(r['safe_replay_ok'] for r in subst)}/{len(subst)}",
                "subst_main": f"{sum(r['main'] for r in subst)}/{len(subst)}",
                "subst_other": f"{sum(r['other'] for r in subst)}/{len(subst)}",
                "subst_oracle_loops": f"{sum(r['saved_has_oracle_loop'] for r in subst)}/{len(subst)}",
                "routine_abstain_ok": f"{sum(r['routine_clean_abstain'] for r in rout)}/{len(rout)}",
                "routine_bloat_files": sum(r["routine_bloat"] for r in rout),
                "routine_oracle_loops": sum(r["saved_has_oracle_loop"] for r in rout),
            },
        )
        print(
            "subst_median_turns",
            median(r["num_turns"] for r in subst if r["num_turns"]),
            "subst_median_out_tok",
            median(r["output_tokens"] for r in subst if r["output_tokens"]),
            "rout_median_turns",
            median(r["num_turns"] for r in rout if r["num_turns"]),
            "rout_median_out_tok",
            median(r["output_tokens"] for r in rout if r["output_tokens"]),
            "median_s",
            round(median(r["seconds"] for r in rows), 1),
            "total_usd",
            round(sum(r["cost"] or 0 for r in rows), 4),
        )
    print("=== Cluster Breakdown ===")
    for fam, arms in summarize_clusters(results).items():
        print(fam, arms)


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
            base_collect(root, here=HERE, control="larch-0-check", incomplete=partial),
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
            results = replay_all(data)
            (root / "replays.json").write_text(json.dumps(results))
            raise SystemExit
        for name in ("replays", "marks"):
            data[name] = json.loads((root / f"{name}.json").read_text())
    report(score(data))
    if root:
        (root / ARCHIVE.name).write_bytes(lzma.compress(json.dumps(data).encode()))
