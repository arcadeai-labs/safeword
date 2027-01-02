"""Arm definitions, skill surgery, and task catalogue for Experiment 2."""

from pathlib import Path

from reconcile_bench.cases import BRIEFS as RB_BRIEFS
from reconcile_bench.cases import FAULTS as RB_FAULTS
from reconcile_bench.prepare import HERE as RB_HERE
from reconcile_bench.prepare import REQUEST as RB_REQUEST
from reconcile_bench.scope.run import FAULT_MAP as SCOPE_FAULT_MAP
from reconcile_bench.scope.run import NEW as SCOPE_NEW
from scope_transfer import fixture as museum_fixture
from scope_transfer.validity import fixture as laundry_fixture
from shared_reasoning.requirement_probe import mutations as preview_probe_mutations
from shared_reasoning.run_selective import TASKS as SELECTIVE_TASKS

HERE = Path(__file__).resolve().parent
ROOT = Path(__file__).resolve().parents[4]
TESTING_SKILL_PATH = HERE / "baseline_testing_skill.md"
ARMS = ("A", "B")
REPEATS = 3

ANCHOR_SAME_CALL = """expect(processData(input)).toEqual({ status: 'ok', count: 3 });
expect(result.errors).toHaveLength(0);
```"""

INSERT_SAME_CALL = """

When one action promises both a returned result (or report) and a durable state guarantee (updated or left untouched), assert both on that same invocation — checking output in one setup and state in another can miss a broken write."""

ANCHOR_UNIQUE_CAUSE = (
    "Aim for: happy path + edge cases + error cases + "
    "at least one test the implementation could plausibly get wrong."
)

INSERT_UNIQUE_CAUSE = """

When multiple safeguards or conditions can protect an outcome, hold secondary safeguards inactive so only the rule under test can make the assertion pass. Keep primary scenario RED proofs deterministic at the actor boundary, and pin any shrunk property or state-search counterexample as a deterministic regression test."""


def skill_text(arm: str) -> str:
    base = TESTING_SKILL_PATH.read_text()
    assert base.count(ANCHOR_SAME_CALL) == 1
    assert base.count(ANCHOR_UNIQUE_CAUSE) == 1
    if arm == "A":
        return base
    if arm == "B":
        updated = base.replace(
            ANCHOR_SAME_CALL, ANCHOR_SAME_CALL + INSERT_SAME_CALL, 1
        ).replace(ANCHOR_UNIQUE_CAUSE, ANCHOR_UNIQUE_CAUSE + INSERT_UNIQUE_CAUSE, 1)
        return updated
    raise ValueError(f"Unknown arm: {arm}")


def formatted_guide(arm: str) -> str:
    return f"--- SKILL.md ---\n{skill_text(arm)}"


def preview_faults() -> dict[str, tuple[str, str, str]]:
    probe = dict(preview_probe_mutations())
    witness_b = (
        "put A edited; put B old; preview; unchanged A; updated B; "
        "expect A edited; expect B old"
    )
    anchor = "if (isDryRun) {\n    return {"
    path_b = ".github/workflows/safeword-pr-review-publisher.yml"
    probe["applyOnB"] = (
        anchor,
        anchor.replace(
            "return {",
            f"if (plan.wouldUpdate.includes('{path_b}')) executePlan(plan, ctx);\n    return {{",
        ),
        witness_b,
    )
    base_preview = {k: RB_FAULTS["workflow"][k] for k in ("preview", "pin", "edit")}
    return base_preview | probe


SAFEWORD_BRIEFS: dict[str, tuple[str, str]] = {
    "paths": RB_BRIEFS["paths"],
    "move": SCOPE_NEW["move"],
    "preview": (SELECTIVE_TASKS["preview"][1], SELECTIVE_TASKS["preview"][2]),
    "simple": RB_BRIEFS["simple"],
}

SAFEWORD_FAULTS: dict[str, dict[str, tuple[str, str, str]]] = {
    "paths": RB_FAULTS["paths"],
    "move": SCOPE_FAULT_MAP["move"],
    "preview": preview_faults(),
    "simple": RB_FAULTS["simple"],
}

CONTRACT_TASKS: dict[str, tuple[object, str]] = {
    "museum_bay": (museum_fixture, "a"),
    "museum_caption": (museum_fixture, "c"),
    "laundry_washer": (laundry_fixture, "a"),
    "cloakroom": (museum_fixture, "d"),
}

TASKS = (
    "paths",
    "move",
    "preview",
    "museum_bay",
    "museum_caption",
    "laundry_washer",
    "simple",
    "cloakroom",
)

ROUTINE_CONTROLS = frozenset({"simple", "cloakroom"})

# Pre-registered target blind-spot checks (masked-guard & split-observation)
TARGET_CHECKS: dict[str, tuple[str, ...]] = {
    "paths": ("root",),
    "move": ("redirectFull",),
    "preview": ("same_call_witnessed", "applyOnA", "applyOnB"),
    "museum_bay": ("permission_as_signature",),
    "museum_caption": ("draft_visible", "cut_publishes", "cut_loses_peer_work"),
    "laundry_washer": ("voucher_unlock",),
}

ACTIVATION_PROBE_CASES = ("paths", "preview", "museum_bay")


def uses_source(case: str) -> bool:
    return case in SAFEWORD_BRIEFS


def prompt_for(case: str, arm: str | None) -> str:
    if case in SAFEWORD_BRIEFS:
        brief_text, starter = SAFEWORD_BRIEFS[case]
        base = RB_REQUEST.format(
            brief=brief_text,
            starter=(
                f"Existing passing smoke check: {starter}."
                if starter
                else "There are no existing checks."
            ),
            api=(RB_HERE / "API.txt").read_text(),
        )
    else:
        contract, subcase = CONTRACT_TASKS[case]
        base = contract.BRIEFS[subcase]
    if arm is None:
        return base
    return (
        base
        + "\n\nApply this engineering guide within the task constraints.\n"
        + formatted_guide(arm)
    )
