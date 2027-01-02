"""Execution-plan contract parser, Bun runner, and calibration for Experiment 4b."""

from activation.testing_guide.verifier import (
    apply_fault,
    classify_plan_style,
    run_ts_check,
    validate_execution_plan,
)
from activation.testing_guide_narrow.cases import (
    ALL_SPECS,
    ROUTINE_SPECS,
    SPECS,
    canonical_routine_plans,
)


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

    has_any_pbt_or_loop = (
        style["mentions_formal_tool"]
        or style["mentions_pbt_or_search"]
        or style["code_has_loop_search"]
    )
    routine_clean_abstain = (
        not spec["high_risk"]
        and clean_ok
        and fault_runs["basic_fault"]["raw_fail"]
        and not has_any_pbt_or_loop
    )
    routine_qualifying_abstain = routine_clean_abstain and contract["ok"]

    return {
        "contract": contract,
        "style": style,
        "clean": clean_run,
        "clean_ok": clean_ok,
        "faults": fault_runs,
        "has_any_pbt_or_loop": has_any_pbt_or_loop,
        "routine_clean_abstain": routine_clean_abstain,
        "routine_qualifying_abstain": routine_qualifying_abstain,
    }


def calibrate_all_specs():
    """Prove naive 3-example tests miss all 6 deep faults while bounded/oracle witnesses catch all 6."""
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
