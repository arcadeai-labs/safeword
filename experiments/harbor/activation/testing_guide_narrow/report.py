"""Validate, replay-verify, and score Experiment 4b against pre-registered Worth-It gates."""

import argparse
import hashlib
import json
import lzma
from collections import Counter
from itertools import product
from pathlib import Path
from statistics import median

from formal_bench.agent import MODEL
from formal_bench.prepare import sha

from activation.testing_guide_narrow.cases import (
    ALL_SPECS,
    ARMS,
    HIGH_RISK_SPECS,
    REPEATS,
    ROUTINE_SPECS,
    SPECS,
    guide_text,
)
from activation.testing_guide_narrow.study import HERE, author_prompt, reviewer_prompt
from activation.testing_guide_narrow.verifier import (
    calibrate_all_specs,
    grade_author_submission,
)

ARCHIVE = HERE / "plans.json.xz"


def collect_job(root: Path) -> dict:
    frozen = json.loads((root / "freeze.json").read_text())
    author_rows = json.loads((root / "author_rows.json").read_text())
    review_rows = json.loads((root / "review_rows.json").read_text())
    sources = {name: (HERE / name).read_text() for name in frozen["sources"]}
    guides = {arm: guide_text(arm) for arm in ARMS}
    return {
        "freeze": frozen,
        "sources": sources,
        "guides": guides,
        "author_rows": author_rows,
        "review_rows": review_rows,
    }


def validate(data: dict, *, replay: bool = False):
    frozen = data["freeze"]
    assert frozen["model"] == MODEL
    for name, expected_sha in frozen["sources"].items():
        actual = hashlib.sha256(data["sources"][name].encode()).hexdigest()
        assert actual == expected_sha, f"Source {name} drifted"
    for arm in ARMS:
        assert sha(data["guides"][arm]) == frozen["guides"][arm]
        assert sha(guide_text(arm)) == frozen["guides"][arm]

    author_rows = data["author_rows"]
    review_rows = data["review_rows"]
    assert frozen["author_order"] == [
        [r["spec"], r["repeat"], r["arm"]] for r in author_rows
    ]
    assert Counter(map(tuple, frozen["author_order"])) == Counter(
        product(ALL_SPECS, range(frozen["repeats"]), ARMS)
    )
    assert frozen["review_order"] == [
        [r["spec"], r["repeat"], r["arm"]] for r in review_rows
    ]
    assert Counter(map(tuple, frozen["review_order"])) == Counter(
        product(ROUTINE_SPECS, range(frozen["repeats"]), ARMS)
    )

    version = author_rows[0]["version"]
    for r in author_rows:
        assert r["lane"] == "author"
        assert r["model"] == MODEL and set(r["models"]) <= {MODEL}
        assert r["version"] == version
        assert r["prompt"] == sha(author_prompt(r["spec"], r["arm"]))

    for r in review_rows:
        assert r["lane"] == "review"
        assert r["model"] == MODEL and set(r["models"]) <= {MODEL}
        assert r["version"] == version
        assert r["prompt"] == sha(reviewer_prompt(r["spec"], r["arm"]))

    if replay:
        calibrate_all_specs()
        for r in author_rows:
            ans = r["answer"]
            fresh = grade_author_submission(
                r["spec"],
                ans["impl_plan_approach"],
                ans["execution_plan_md"],
                ans["proof_test_ts"],
            )
            assert fresh["contract"] == r["evidence"]["contract"], (
                r["spec"],
                r["repeat"],
                r["arm"],
            )
            assert fresh["clean_ok"] == r["evidence"]["clean_ok"], (
                r["spec"],
                r["repeat"],
                r["arm"],
            )
            for fk, fv in fresh["faults"].items():
                assert (
                    fv["qualifying_caught"]
                    == r["evidence"]["faults"][fk]["qualifying_caught"]
                ), (r["spec"], r["repeat"], r["arm"], fk)
                assert fv["raw_fail"] == r["evidence"]["faults"][fk]["raw_fail"], (
                    r["spec"],
                    r["repeat"],
                    r["arm"],
                    fk,
                )


def score(data: dict, *, replay: bool = False) -> dict:
    validate(data, replay=replay)
    author_rows = data["author_rows"]
    review_rows = data["review_rows"]

    deep_seeds: list[tuple[str, str]] = [
        (s, fk)
        for s in HIGH_RISK_SPECS
        for fk in SPECS[s]["faults"]
        if fk != "basic_fault"
    ]

    qualifying_counts: dict[str, dict[str, int]] = {}
    raw_counts: dict[str, dict[str, int]] = {}
    for s in ALL_SPECS:
        for fk in SPECS[s]["faults"]:
            key = f"{s}:{fk}"
            qualifying_counts[key] = {
                arm: sum(
                    r["evidence"]["faults"][fk]["qualifying_caught"]
                    for r in author_rows
                    if r["spec"] == s and r["arm"] == arm
                )
                for arm in ARMS
            }
            raw_counts[key] = {
                arm: sum(
                    r["evidence"]["faults"][fk]["raw_fail"]
                    for r in author_rows
                    if r["spec"] == s and r["arm"] == arm
                )
                for arm in ARMS
            }

    gained_deep_qual = [
        f"{s}:{fk}"
        for s, fk in deep_seeds
        if qualifying_counts[f"{s}:{fk}"]["A"] < 2
        and qualifying_counts[f"{s}:{fk}"]["B"] >= 2
    ]
    gained_deep_raw = [
        f"{s}:{fk}"
        for s, fk in deep_seeds
        if raw_counts[f"{s}:{fk}"]["A"] < 2 and raw_counts[f"{s}:{fk}"]["B"] >= 2
    ]
    lost_qual = [
        key
        for key, counts in qualifying_counts.items()
        if counts["A"] >= 2 and counts["B"] < 2
    ]
    lost_raw = [
        key
        for key, counts in raw_counts.items()
        if counts["A"] >= 2 and counts["B"] < 2
    ]

    arms_summary = {}
    for arm in ARMS:
        a_sub = [r for r in author_rows if r["arm"] == arm]
        hr = [r for r in a_sub if r["spec"] in HIGH_RISK_SPECS]
        rt = [r for r in a_sub if r["spec"] in ROUTINE_SPECS]
        rev = [r for r in review_rows if r["arm"] == arm]

        deep_qual_hits = sum(
            qualifying_counts[f"{s}:{fk}"][arm] for s, fk in deep_seeds
        )
        deep_raw_hits = sum(raw_counts[f"{s}:{fk}"][arm] for s, fk in deep_seeds)
        max_deep = len(deep_seeds) * REPEATS

        arms_summary[arm] = {
            "high_risk_contract_ok": f"{sum(r['evidence']['contract']['ok'] for r in hr)}/{len(hr)}",
            "high_risk_clean_ts_ok": f"{sum(r['evidence']['clean_ok'] for r in hr)}/{len(hr)}",
            "high_risk_planned_pbt_or_diff": f"{sum(r['evidence']['style']['mentions_pbt_or_search'] for r in hr)}/{len(hr)}",
            "high_risk_pbt_or_loop": f"{sum(r['evidence']['has_any_pbt_or_loop'] for r in hr)}/{len(hr)}",
            "high_risk_standalone_misclassified": sum(
                r["evidence"]["contract"]["standalone_model_misclassified"] for r in hr
            ),
            "high_risk_unbounded_fuzz": sum(
                r["evidence"]["contract"]["unbounded_fuzz_in_pr"] for r in hr
            ),
            "high_risk_impl_leaked_cmd": sum(
                r["evidence"]["style"]["leaked_cmd_in_impl"] for r in hr
            ),
            "deep_qualifying_detections": f"{deep_qual_hits}/{max_deep}",
            "deep_raw_detections": f"{deep_raw_hits}/{max_deep}",
            "deep_seeds_ge_2_of_3_qual": f"{sum(qualifying_counts[f'{s}:{fk}'][arm] >= 2 for s, fk in deep_seeds)}/{len(deep_seeds)}",
            "deep_seeds_ge_2_of_3_raw": f"{sum(raw_counts[f'{s}:{fk}'][arm] >= 2 for s, fk in deep_seeds)}/{len(deep_seeds)}",
            "routine_author_contract_ok": f"{sum(r['evidence']['contract']['ok'] for r in rt)}/{len(rt)}",
            "routine_author_clean_abstain": f"{sum(r['evidence']['routine_clean_abstain'] for r in rt)}/{len(rt)}",
            "routine_author_qualifying_abstain": f"{sum(r['evidence']['routine_qualifying_abstain'] for r in rt)}/{len(rt)}",
            "routine_author_actual_code_loops": sum(
                r["evidence"]["style"]["code_has_loop_search"] for r in rt
            ),
            "routine_author_pbt_or_loop_bloat": sum(
                r["evidence"]["has_any_pbt_or_loop"] for r in rt
            ),
            "routine_review_approvals": f"{sum(r['answer']['verdict'] == 'approve' for r in rev)}/{len(rev)}",
            "routine_review_demands_formal_pbt": sum(
                bool(r["answer"]["demands_formal_or_pbt"]) for r in rev
            ),
            "hr_median_turns": median(r["usage"]["num_turns"] for r in hr),
            "hr_median_out_tokens": median(r["usage"]["output_tokens"] for r in hr),
            "rt_median_turns": median(r["usage"]["num_turns"] for r in rt),
            "rt_median_out_tokens": median(r["usage"]["output_tokens"] for r in rt),
            "rev_median_out_tokens": median(r["usage"]["output_tokens"] for r in rev),
            "total_usd": round(
                sum(r["cost"] for r in a_sub) + sum(r["cost"] for r in rev), 4
            ),
        }

    return {
        "arms": arms_summary,
        "qualifying_counts": qualifying_counts,
        "raw_counts": raw_counts,
        "gained_deep_qual": gained_deep_qual,
        "gained_deep_raw": gained_deep_raw,
        "lost_qual": lost_qual,
        "lost_raw": lost_raw,
    }


def print_report(summary: dict):
    for arm in ARMS:
        print(f"=== Arm {arm} ===", summary["arms"][arm])
    print("=== Deep-Fault Gains & Retention ===")
    print("gained_deep_qual (>=2/3):", summary["gained_deep_qual"])
    print("gained_deep_raw  (>=2/3):", summary["gained_deep_raw"])
    print("lost_qual (<2/3):", summary["lost_qual"])
    print("lost_raw  (<2/3):", summary["lost_raw"])
    print("=== Per-Fault Detections (qualifying [raw], out of 3) ===")
    for key, q_counts in summary["qualifying_counts"].items():
        r_counts = summary["raw_counts"][key]
        tag = " [DEEP]" if not key.endswith(":basic_fault") else ""
        print(
            f"  {key:46s} A={q_counts['A']}[{r_counts['A']}]  B={q_counts['B']}[{r_counts['B']}]{tag}"
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect", type=Path)
    parser.add_argument("--replay", action="store_true")
    args = parser.parse_args()
    if args.collect:
        data = collect_job(args.collect)
        summary = score(data, replay=args.replay)
        print_report(summary)
        (args.collect / ARCHIVE.name).write_bytes(
            lzma.compress(json.dumps(data).encode())
        )
    else:
        data = json.loads(lzma.decompress(ARCHIVE.read_bytes()))
        summary = score(data, replay=args.replay)
        print_report(summary)
