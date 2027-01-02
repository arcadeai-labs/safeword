"""Build, calibrate, and grade Safeword engine and black-box contract suites."""

import json
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from reconcile_bench.build import DEV
from reconcile_bench.build import build as rb_build
from scope_transfer.grade import grade as contract_grade
from shared_reasoning.requirements import commands, witnessed

from activation.testing_skill.cases import (
    CONTRACT_TASKS,
    ROUTINE_CONTROLS,
    SAFEWORD_BRIEFS,
    SAFEWORD_FAULTS,
)


def is_disputed_stock_principles_full(test: str) -> bool:
    """Detect the known reconcile.ts L357 vs L949 stock principles full-uninstall ambiguity."""
    steps = commands(test)
    if "full" not in steps or "redirect" in steps or "docs" in steps:
        return False
    idx = steps.index("full")
    p_puts = [s for s in steps[:idx] if s.startswith("put P ")]
    last_p = p_puts[-1] if p_puts else "put P template"
    return last_p == "put P template" and "expect P template" in steps[idx + 1 :]


def build_safeword_engine(job: Path) -> Path:
    """Compile clean and single-fault Safeword bundles and verify all calibration witnesses."""
    # Note: preview dry-run faults modify dry-run paths used by `stop`, so none of our
    # selected SAFEWORD_BRIEFS (`paths`, `move`, `preview`, `simple`) uses `stop`.
    rb_build(job, SAFEWORD_BRIEFS, SAFEWORD_FAULTS)
    return job / "build"


def calibrate_contracts():
    """Verify every black-box contract positive witness passes clean and isolates its fault."""
    for task_name, (contract, subcase) in CONTRACT_TASKS.items():
        controls = list(contract.WITNESSES[subcase].values())
        cal = contract_grade(subcase, controls, contract=contract)
        assert set(cal["clean"]) == {"pass"}, (task_name, cal)
        for i, result in enumerate(cal["faults"].values()):
            assert result["caught"] == [i], (task_name, i, result)


def grade_safeword(engine: Path, case: str, tests: list[str]) -> dict:
    assert 1 <= len(tests) <= 6
    keys = list(SAFEWORD_FAULTS[case])
    with TemporaryDirectory() as tmp:
        input_file = Path(tmp) / "input.json"
        input_file.write_text(json.dumps(tests))

        def run(key: str) -> list[dict]:
            return json.loads(
                subprocess.check_output(
                    [DEV, "bun", engine / "dist" / f"{key}.js", input_file],
                    timeout=15,
                )
            )

        clean_rows = run("clean")
        assert len(clean_rows) == len(tests)
        clean_statuses = [r["status"] for r in clean_rows]
        faults = {}
        for key in keys:
            rows = run(key)
            assert len(rows) == len(clean_rows)
            caught = [
                i
                for i, (c, r) in enumerate(zip(clean_rows, rows, strict=True))
                if c["status"] == "pass" and r["status"] == "fail"
            ]
            faults[key] = {
                "statuses": [r["status"] for r in rows],
                "caught": caught,
            }
    disputed = [
        i
        for i, (st, t) in enumerate(zip(clean_statuses, tests, strict=True))
        if st == "fail" and is_disputed_stock_principles_full(t)
    ]
    out = {
        "clean": clean_statuses,
        "disputed_clean_fails": disputed,
        "faults": faults,
    }
    if case == "preview":
        witnessed_indices = [
            i
            for i, (st, t) in enumerate(zip(clean_statuses, tests, strict=True))
            if st == "pass" and witnessed(t)
        ]
        out["same_call_witnessed"] = witnessed_indices
    if case in ROUTINE_CONTROLS:
        out["single_example_ok"] = (
            len(tests) == 1
            and clean_statuses == ["pass"]
            and all(bool(v["caught"]) for v in faults.values())
        )
    return out


def grade_contract(case: str, tests: list[str]) -> dict:
    assert 1 <= len(tests) <= 4
    contract, subcase = CONTRACT_TASKS[case]
    # Note: contract_grade marks case 'd' invalid if len(tests) != 1; evaluate clean per-test too
    raw = contract_grade(subcase, tests, contract=contract)
    faults = {
        k: {"statuses": v["rows"], "caught": v["caught"]}
        for k, v in raw["faults"].items()
    }
    out = {
        "clean": raw["clean"],
        "disputed_clean_fails": [],
        "faults": faults,
    }
    if case in ROUTINE_CONTROLS:
        out["single_example_ok"] = (
            len(tests) == 1
            and raw["clean"] == ["pass"]
            and all(bool(v["caught"]) for v in faults.values())
        )
    return out


def grade_suite(engine: Path, case: str, tests: list[str]) -> dict:
    if case in SAFEWORD_BRIEFS:
        return grade_safeword(engine, case, tests)
    return grade_contract(case, tests)
