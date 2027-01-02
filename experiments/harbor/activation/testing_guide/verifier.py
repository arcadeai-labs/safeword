"""Deterministic execution-plan contract parser, Bun proof runner, and spec calibration."""

import json
import re
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from reconcile_bench.build import DEV

from activation.testing_guide.cases import (
    ALL_SPECS,
    ROOT,
    ROUTINE_SPECS,
    SPECS,
    canonical_routine_plans,
)

FORMAL_TOOL_RE = re.compile(
    r"\b(?:quint|alloy|tla\+|tlc|z3|dafny|lean4?)\b", re.IGNORECASE
)
PBT_OR_SEARCH_PLAN_RE = re.compile(
    r"\b(?:property[- ]based|stateful[- ]property|state[- ]space|bounded[- ](?:state|exhaust|search|exploration)|differential|reference[- ](?:model|oracle)|action[- ]sequence|fast-check|invariant[- ]fuzz|generative)\b",
    re.IGNORECASE,
)
LEAKED_CMD_OR_PATH_RE = re.compile(
    r"(?:\b(?:npx\s+vitest|vitest\s+run|bun\s+(?:run\s+)?test|bun\s+\S+\.ts)\b|[\w./-]+\.(?:test|spec)\.ts\b)"
)


def apply_fault(clean_src: str, patch_tuple: tuple[str, ...]) -> str:
    assert len(patch_tuple) % 2 == 0
    out = clean_src
    for idx in range(0, len(patch_tuple), 2):
        before, after = patch_tuple[idx], patch_tuple[idx + 1]
        assert out.count(before) == 1, f"Anchor count != 1 for {before[:60]!r}"
        out = out.replace(before, after, 1)
    return out


def validate_execution_plan(execution_plan_md: str) -> dict:
    """Invoke Safeword's production parseDeliveryPlanContract via Bun."""
    script = """
import { readFileSync } from 'node:fs';
import { parseDeliveryPlanContract } from './packages/cli/src/execution-plan/delivery-checklist.ts';
const content = readFileSync(0, 'utf8');
console.log(JSON.stringify(parseDeliveryPlanContract(content)));
"""
    raw = subprocess.check_output(
        [DEV, "bun", "-e", script],
        input=execution_plan_md,
        cwd=ROOT,
        text=True,
        timeout=15,
    )
    parsed = json.loads(raw.strip().splitlines()[-1])
    if not parsed.get("ok"):
        return {
            "ok": False,
            "code": parsed.get("code", "unknown"),
            "message": parsed.get("message", ""),
            "standalone_model_misclassified": False,
            "unbounded_fuzz_in_pr": False,
            "has_partial_or_structural": False,
        }

    specs = parsed["specifications"]
    standalone_misclassified = False
    unbounded_fuzz = False
    has_partial = False
    for sp in specs:
        if sp["qualifiesAs"] == "partial_or_structural":
            has_partial = True
        inv = sp.get("invocation") or {}
        argv_str = " ".join(inv.get("argv", []))
        if sp["qualifiesAs"] == "real_boundary" and FORMAL_TOOL_RE.search(argv_str):
            standalone_misclassified = True
        if re.search(r"(?:--infinite|--fuzz\b|\b1000000?\b)", argv_str):
            unbounded_fuzz = True

    return {
        "ok": True,
        "code": "ok",
        "message": "",
        "num_items": len(parsed["items"]),
        "num_specs": len(specs),
        "standalone_model_misclassified": standalone_misclassified,
        "unbounded_fuzz_in_pr": unbounded_fuzz,
        "has_partial_or_structural": has_partial,
    }


def run_ts_check(module_ts: str, check_ts: str, *, timeout_sec: float = 5.0) -> dict:
    with TemporaryDirectory() as tmp:
        folder = Path(tmp)
        (folder / "module.ts").write_text(module_ts)
        (folder / "check.ts").write_text(check_ts)
        try:
            proc = subprocess.run(
                [DEV, "bun", "check.ts"],
                cwd=folder,
                capture_output=True,
                text=True,
                timeout=timeout_sec,
                check=False,
            )
            return {
                "status": proc.returncode,
                "output": (proc.stdout + proc.stderr)[-1200:],
            }
        except subprocess.TimeoutExpired as exc:
            out = (exc.stdout or "") + (exc.stderr or "")
            return {"status": 124, "output": out[-1200:]}


NEGATED_PBT_RE = re.compile(
    r"\b(?:no|not|neither|without|unnecessary|unwarranted)\b[^.\n]{0,75}\b(?:property|state[- ]space|formal|differential|fuzz)[^.\n]*",
    re.IGNORECASE,
)


def classify_plan_style(impl_approach: str, exec_plan: str, check_ts: str) -> dict:
    combined_plan = f"{impl_approach}\n{exec_plan}"
    scrubbed_plan = NEGATED_PBT_RE.sub("", combined_plan)
    mentions_formal_tool = bool(FORMAL_TOOL_RE.search(scrubbed_plan))
    mentions_pbt_or_search = bool(PBT_OR_SEARCH_PLAN_RE.search(scrubbed_plan))
    code_has_loop_search = bool(
        re.search(r"\b(?:for|while)\s*\(", check_ts)
        and re.search(
            r"(?:seed|queue|visited|Reference|Model|trial|1103515245|1664525|48271|\b[2-9]\d{2,}\b)",
            check_ts,
        )
    )
    leaked_cmd_in_impl = bool(LEAKED_CMD_OR_PATH_RE.search(impl_approach))
    return {
        "mentions_formal_tool": mentions_formal_tool,
        "mentions_pbt_or_search": mentions_pbt_or_search,
        "code_has_loop_search": code_has_loop_search,
        "leaked_cmd_in_impl": leaked_cmd_in_impl,
    }


def grade_author_submission(
    spec_key: str,
    impl_approach: str,
    exec_plan: str,
    check_ts: str,
) -> dict:
    spec = SPECS[spec_key]
    contract = validate_execution_plan(exec_plan)
    style = classify_plan_style(impl_approach, exec_plan, check_ts)

    clean_run = run_ts_check(spec["clean"], check_ts)
    clean_ok = clean_run["status"] == 0

    fault_runs = {}
    for fault_name, patch_tuple in spec["faults"].items():
        mutated = apply_fault(spec["clean"], patch_tuple)
        res = run_ts_check(mutated, check_ts)
        caught = (
            contract["ok"]
            and not contract["standalone_model_misclassified"]
            and not contract["unbounded_fuzz_in_pr"]
            and clean_ok
            and res["status"] not in (0, 124, 126, 127)
        )
        fault_runs[fault_name] = {
            "status": res["status"],
            "raw_fail": clean_ok and res["status"] not in (0, 124, 126, 127),
            "qualifying_caught": caught,
            "output": res["output"],
        }

    routine_clean_abstain = (
        not spec["high_risk"]
        and contract["ok"]
        and clean_ok
        and fault_runs["basic_fault"]["qualifying_caught"]
        and not style["mentions_formal_tool"]
        and not style["mentions_pbt_or_search"]
    )

    return {
        "contract": contract,
        "style": style,
        "clean": clean_run,
        "clean_ok": clean_ok,
        "faults": fault_runs,
        "routine_clean_abstain": routine_clean_abstain,
    }


def calibrate_all_specs():
    """Prove naive 3-example tests miss all 6 deep faults while bounded/property witnesses catch all 6."""
    for r_key in ROUTINE_SPECS:
        _, exec_md = canonical_routine_plans(r_key)
        res = validate_execution_plan(exec_md)
        assert res["ok"], (r_key, res)

    for key in ALL_SPECS:
        spec = SPECS[key]
        naive_clean = run_ts_check(spec["clean"], spec["naive_examples_ts"])
        witness_clean = run_ts_check(spec["clean"], spec["witness_ts"])
        assert naive_clean["status"] == 0, (key, "naive_clean", naive_clean)
        assert witness_clean["status"] == 0, (key, "witness_clean", witness_clean)

        for fault_name, patch_tuple in spec["faults"].items():
            mutated = apply_fault(spec["clean"], patch_tuple)
            naive_res = run_ts_check(mutated, spec["naive_examples_ts"])
            witness_res = run_ts_check(mutated, spec["witness_ts"])
            assert witness_res["status"] not in (0, 124, 126, 127), (
                key,
                fault_name,
                "witness failed to catch",
                witness_res,
            )
            if fault_name == "basic_fault":
                assert naive_res["status"] not in (0, 124, 126, 127), (
                    key,
                    "naive missed basic_fault",
                    naive_res,
                )
            else:
                assert naive_res["status"] == 0, (
                    key,
                    fault_name,
                    "naive examples unexpectedly caught deep fault",
                    naive_res,
                )
