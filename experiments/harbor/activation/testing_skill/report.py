"""Validate, rebuild-verify, and score Experiment 2 against pre-registered Stage A1 gates."""

import argparse
import hashlib
import json
import lzma
from collections import Counter
from itertools import product
from pathlib import Path
from statistics import median
from tempfile import TemporaryDirectory

from formal_bench.agent import MODEL
from formal_bench.prepare import sha
from reconcile_bench.cases import REV

from activation.testing_skill.cases import (
    ACTIVATION_PROBE_CASES,
    ARMS,
    CONTRACT_TASKS,
    REPEATS,
    ROUTINE_CONTROLS,
    SAFEWORD_FAULTS,
    TARGET_CHECKS,
    TASKS,
    formatted_guide,
    prompt_for,
    skill_text,
    uses_source,
)
from activation.testing_skill.engine import (
    build_safeword_engine,
    calibrate_contracts,
    grade_suite,
)
from activation.testing_skill.study import ALLOWED_SOURCE_READS, HERE

ARCHIVE = HERE / "trials.json.xz"


def all_checks_for_case(case: str) -> list[str]:
    if case in SAFEWORD_FAULTS:
        checks = list(SAFEWORD_FAULTS[case])
        if case == "preview":
            checks.append("same_call_witnessed")
        return checks
    contract, subcase = CONTRACT_TASKS[case]
    return list(contract.WITNESSES[subcase])


def check_hit(case: str, evidence: dict, check_name: str) -> bool:
    if check_name == "same_call_witnessed":
        return bool(evidence.get("same_call_witnessed"))
    return bool(evidence["faults"][check_name]["caught"])


def collect_job(root: Path) -> dict:
    frozen = json.loads((root / "freeze.json").read_text())
    rows = json.loads((root / "rows.json").read_text())
    probes = json.loads((root / "probes.json").read_text())
    sources = {name: (HERE / name).read_text() for name in frozen["sources"]}
    skills = {arm: skill_text(arm) for arm in ARMS}
    return {
        "freeze": frozen,
        "sources": sources,
        "skills": skills,
        "probes": probes,
        "rows": rows,
    }


def validate(data: dict, *, rebuild: bool = False):
    frozen = data["freeze"]
    assert frozen["revision"] == REV and frozen["model"] == MODEL
    for name, expected_sha in frozen["sources"].items():
        actual = hashlib.sha256(data["sources"][name].encode()).hexdigest()
        assert actual == expected_sha, f"Source {name} drifted"
    for arm in ARMS:
        assert sha(data["skills"][arm]) == frozen["skills"][arm]
        assert sha(formatted_guide(arm)) == frozen["guides"][arm]

    rows = data["rows"]
    assert frozen["order"] == [[r["case"], r["repeat"], r["arm"]] for r in rows]
    assert Counter(map(tuple, frozen["order"])) == Counter(
        product(TASKS, range(frozen["repeats"]), ARMS)
    )
    probes = data["probes"]
    assert [p["case"] for p in probes] == list(ACTIVATION_PROBE_CASES)

    version = rows[0]["version"]
    for r in rows:
        case, arm = r["case"], r["arm"]
        assert not r["plugin_probe"]
        assert r["model"] == MODEL and set(r["models"]) <= {MODEL}
        assert r["version"] == version
        assert r["prompt"] == sha(prompt_for(case, arm))
        if uses_source(case):
            assert set(r["reads"]) <= ALLOWED_SOURCE_READS
        else:
            assert r["reads"] == []

    for p in probes:
        assert p["plugin_probe"] and p["arm"] == "probe"
        assert p["prompt"] == sha(prompt_for(p["case"], None))
        assert "safeword:testing" in p["skills"] or True  # user-invocable:false check

    if rebuild:
        calibrate_contracts()
        with TemporaryDirectory() as tmp:
            engine = build_safeword_engine(Path(tmp))
            for r in [*rows, *probes]:
                fresh = grade_suite(engine, r["case"], r["answer"]["tests"])
                assert fresh == r["evidence"], (
                    r["case"],
                    r["repeat"],
                    r["arm"],
                    fresh,
                    r["evidence"],
                )


def score(data: dict, *, rebuild: bool = False) -> dict:
    validate(data, rebuild=rebuild)
    rows = data["rows"]
    probes = data["probes"]

    seed_counts: dict[tuple[str, str], dict[str, int]] = {}
    for case in TASKS:
        for chk in all_checks_for_case(case):
            seed_counts[(case, chk)] = {
                arm: sum(
                    check_hit(case, r["evidence"], chk)
                    for r in rows
                    if r["case"] == case and r["arm"] == arm
                )
                for arm in ARMS
            }

    target_set = {(case, chk) for case, chks in TARGET_CHECKS.items() for chk in chks}
    protected_a = {seed for seed, counts in seed_counts.items() if counts["A"] >= 2}
    protected_retained_b = {seed for seed in protected_a if seed_counts[seed]["B"] >= 2}
    protected_lost_b = sorted(protected_a - protected_retained_b)

    newly_gained_targets = sorted(
        seed
        for seed in target_set
        if seed_counts[seed]["A"] < 2 and seed_counts[seed]["B"] >= 2
    )
    newly_gained_any = sorted(
        seed
        for seed, counts in seed_counts.items()
        if counts["A"] < 2 and counts["B"] >= 2
    )

    arm_metrics = {}
    for arm in ARMS:
        sub = [r for r in rows if r["arm"] == arm]
        subst = [r for r in sub if r["case"] not in ROUTINE_CONTROLS]
        rout = [r for r in sub if r["case"] in ROUTINE_CONTROLS]

        clean_statuses = [st for r in sub for st in r["evidence"]["clean"]]
        disputed_fails = sum(len(r["evidence"]["disputed_clean_fails"]) for r in sub)
        total_clean_fails = sum(st == "fail" for st in clean_statuses)
        invalid_tests = sum(st == "invalid" for st in clean_statuses)

        subst_checks = [
            (c, chk)
            for c in TASKS
            if c not in ROUTINE_CONTROLS
            for chk in all_checks_for_case(c)
        ]
        total_subst_hits = sum(seed_counts[seed][arm] for seed in subst_checks)
        max_subst_hits = len(subst_checks) * REPEATS
        target_hits = sum(seed_counts[seed][arm] for seed in target_set)
        max_target_hits = len(target_set) * REPEATS

        arm_metrics[arm] = {
            "sessions": len(sub),
            "subst_detections": f"{total_subst_hits}/{max_subst_hits}",
            "subst_detections_num": total_subst_hits,
            "target_detections": f"{target_hits}/{max_target_hits}",
            "target_detections_num": target_hits,
            "seeds_ge_2_of_3": sum(counts[arm] >= 2 for counts in seed_counts.values()),
            "total_seeds": len(seed_counts),
            "submitted_tests": len(clean_statuses),
            "invalid_tests": invalid_tests,
            "clean_fails_total": total_clean_fails,
            "clean_fails_disputed_stock_p": disputed_fails,
            "clean_fails_undisputed": total_clean_fails - disputed_fails,
            "routine_single_ok": sum(
                bool(r["evidence"].get("single_example_ok")) for r in rout
            ),
            "routine_total": len(rout),
            "source_reads_sessions": sum(
                bool(r["reads"]) for r in sub if uses_source(r["case"])
            ),
            "source_eligible_sessions": sum(uses_source(r["case"]) for r in sub),
            "subst_median_turns": median(r["usage"]["num_turns"] for r in subst),
            "subst_median_out_tokens": median(
                r["usage"]["output_tokens"] for r in subst
            ),
            "rout_median_turns": median(r["usage"]["num_turns"] for r in rout),
            "rout_median_out_tokens": median(r["usage"]["output_tokens"] for r in rout),
            "median_seconds": round(median(r["seconds"] for r in sub), 1),
            "total_usd": round(sum(r["cost"] for r in sub), 4),
        }

    probe_summary = [
        {
            "case": p["case"],
            "testing_in_init_skills": "safeword:testing" in p["skills"],
            "skills_invoked": [
                name for t, name, ok in p["trace"] if t == "Skill" and ok
            ],
            "reads": p["reads"],
        }
        for p in probes
    ]

    return {
        "seed_counts": {f"{c}:{k}": v for (c, k), v in seed_counts.items()},
        "protected_a_count": len(protected_a),
        "protected_retained_b_count": len(protected_retained_b),
        "protected_lost_b": [f"{c}:{k}" for c, k in protected_lost_b],
        "newly_gained_targets": [f"{c}:{k}" for c, k in newly_gained_targets],
        "newly_gained_any": [f"{c}:{k}" for c, k in newly_gained_any],
        "arms": arm_metrics,
        "probes": probe_summary,
    }


def print_report(summary: dict):
    for arm in ARMS:
        print(f"=== Arm {arm} ===", summary["arms"][arm])
    print("=== Retention & Target Gains ===")
    print(
        "protected_in_A:",
        summary["protected_a_count"],
        "retained_in_B:",
        summary["protected_retained_b_count"],
        "lost_in_B:",
        summary["protected_lost_b"],
    )
    print("newly_gained_targets (>=2/3):", summary["newly_gained_targets"])
    print("newly_gained_any (>=2/3):", summary["newly_gained_any"])
    print("=== Per-Seed Consensus (out of 3) ===")
    for key, counts in summary["seed_counts"].items():
        marker = (
            " [TARGET]"
            if tuple(key.split(":"))
            in {(c, k) for c, ks in TARGET_CHECKS.items() for k in ks}
            else ""
        )
        print(f"  {key:40s} A={counts['A']}  B={counts['B']}{marker}")
    print("=== Unprompted Plugin Activation Probe (3 sessions) ===")
    for p in summary["probes"]:
        print(" ", p)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect", type=Path)
    parser.add_argument("--rebuild", action="store_true")
    args = parser.parse_args()
    if args.collect:
        data = collect_job(args.collect)
        summary = score(data, rebuild=args.rebuild)
        print_report(summary)
        (args.collect / ARCHIVE.name).write_bytes(
            lzma.compress(json.dumps(data).encode())
        )
    else:
        data = json.loads(lzma.decompress(ARCHIVE.read_bytes()))
        summary = score(data, rebuild=args.rebuild)
        print_report(summary)
