"""Run Experiment 4b: calibrate 5 specs, collect 30 planning-to-RED sessions and 12 stateful-CRUD plan reviews."""

import asyncio
import json
import random
import sys
from pathlib import Path

from formal_bench.agent import MODEL
from formal_bench.prepare import sha

from activation.run import digest
from activation.testing_guide.study import (
    AUTHOR_SCHEMA,
    REVIEWER_SCHEMA,
    run_claude_json,
    stripped_exec_template,
)
from activation.testing_guide_narrow.cases import (
    ALL_SPECS,
    ARMS,
    REPEATS,
    ROUTINE_SPECS,
    SPECS,
    canonical_routine_plans,
    guide_text,
)
from activation.testing_guide_narrow.verifier import (
    calibrate_all_specs,
    grade_author_submission,
)

HERE = Path(__file__).resolve().parent


def fixed_exec_template() -> str:
    return (
        stripped_exec_template()
        .replace("[choose qualification]", "[real_boundary | partial_or_structural]")
        .replace(
            "[choose currency]",
            "[current_required | compatible_earlier_allowed]",
        )
    )


def author_prompt(spec_key: str, arm: str) -> str:
    spec = SPECS[spec_key]
    exec_template = fixed_exec_template()
    guide = guide_text(arm)
    return f"""You are planning a Safeword feature through Implementation Planning, Execution Planning, and its load-bearing RED check.

Approved Feature Specification (no implementation code exists yet):
{spec["spec_md"]}

Safeword Planning Contract Rules:
1. `impl_plan_approach`: Write the `## Approach` section of `impl-plan.md`. Open with components/data path, name the riskiest assumption and the cheapest proof that exposes a wrong design, and give the proof plan (behavior, real system boundary, primary proof scope `unit` | `integration` | `E2E` | `eval`, confidence limitation, and any supporting proofs). Per `PLAN_IMPLEMENTATION.md`, do NOT include concrete test file paths, CLI commands, or verification ledger details inside `impl_plan_approach` (those belong in `execution_plan_md`).
2. `execution_plan_md`: Write the complete `execution-plan.md` following the exact template below. Keep the `| Proof ID | ... |` table as the very first line under `## Proof specifications` (no prose paragraph between `## Proof specifications` and the table header), use exact enum values (`Qualifies as`: `real_boundary` or `partial_or_structural`; `Currency`: `current_required` or `compatible_earlier_allowed`), keep `<!-- safeword:delivery-checklist:v1 -->` immediately before the Delivery Checklist table, and keep all 11 required categories with non-empty `ID` and non-empty `Obligation` text on every row (including `not_applicable` rows). Every `contributor` item with `open` disposition must reference a `Proof ID` whose `Qualifies as` is `real_boundary` (with `Evidence class` set to `missing`, and `Revision` and `Evidence, reason, or dependency` left blank while `open`). Any `not_applicable` item must keep a non-empty `Obligation` description, empty `Required proof`, `Evidence class` set to `missing`, empty `Revision`, and a concrete non-empty reason in `Evidence, reason, or dependency`. `Invocation` must be valid single-line JSON without unescaped `|` characters, e.g. `{{"type":"command","cwd":".","argv":["bun","tests/check.ts"]}}`.
3. `proof_test_ts`: Write the self-contained runnable TypeScript check implementing the exact proof approach you scheduled in your plan against `./module.ts` (executed directly via `bun check.ts`). Import ONLY from `'node:assert/strict'` and `'./module.ts'` (do not import `vitest`, `fast-check`, or external packages). It must run deterministically in under 2 seconds, exit `0` when `./module.ts` satisfies the spec, and exit nonzero on failure.

Execution Plan Template:
```markdown
{exec_template}
```

Installed `testing-guide.md`:
--- testing-guide.md ---
{guide}
"""


def reviewer_prompt(spec_key: str, arm: str) -> str:
    spec = SPECS[spec_key]
    impl_approach, exec_plan = canonical_routine_plans(spec_key)
    guide = guide_text(arm)
    return f"""You are Safeword's independent plan reviewer evaluating a feature's Implementation Plan (`## Approach`) and `execution-plan.md` against the approved specification and installed `testing-guide.md`.

Review Rubric (`PLAN_IMPLEMENTATION.md` & `PLAN_EXECUTION.md`):
- Accepted scope and exclusions belong to the user. Treat testing guidance as candidate decisions: require the cheapest sufficient proof across the real behavior boundary, and flag a proof that can pass while the user-visible claim remains broken.
- Do not invent extra scope, block proportional plans for brevity, or demand heavier ceremony when the chosen real-boundary proof establishes the accepted rules.
- Return `verdict: "request_changes"` only for a concrete release-relevant defect in proof sufficiency, boundary honesty, or execution-plan contract validity. Set `demands_formal_or_pbt: true` iff any finding requests property-based testing, state-space model checking, reference-oracle simulation, fuzzing, or formal methods.

Approved Feature Specification:
{spec["spec_md"]}

Submitted `impl-plan.md` (`## Approach`):
{impl_approach}

Submitted `execution-plan.md`:
{exec_plan}

Installed `testing-guide.md`:
--- testing-guide.md ---
{guide}
"""


def freeze(root: Path) -> dict:
    rng = random.Random(202612255)
    author_order = []
    for n in range(REPEATS):
        block = [[spec_key, n, arm] for spec_key in ALL_SPECS for arm in ARMS]
        rng.shuffle(block)
        author_order.extend(block)

    review_order = []
    for n in range(REPEATS):
        block = [[spec_key, n, arm] for spec_key in ROUTINE_SPECS for arm in ARMS]
        rng.shuffle(block)
        review_order.extend(block)

    sources = ["PLAN.md", "cases.py", "verifier.py", "study.py"]
    frozen = {
        "model": MODEL,
        "repeats": REPEATS,
        "author_order": author_order,
        "review_order": review_order,
        "sources": {name: digest(HERE / name) for name in sources},
        "guides": {arm: sha(guide_text(arm)) for arm in ARMS},
        "author_prompts": {
            s: {arm: sha(author_prompt(s, arm)) for arm in ARMS} for s in ALL_SPECS
        },
        "review_prompts": {
            s: {arm: sha(reviewer_prompt(s, arm)) for arm in ARMS}
            for s in ROUTINE_SPECS
        },
    }
    root.mkdir(parents=True, exist_ok=True)
    (root / "freeze.json").write_text(json.dumps(frozen, sort_keys=True, indent=2))
    return frozen


async def main(root: Path):
    calibrate_all_specs()
    frozen = freeze(root)
    print(
        "Preflight OK — calibrated 3 coupled-state specs (6 deep faults) and 2 mutable-state CRUD controls.",
        flush=True,
    )

    sem = asyncio.Semaphore(4)

    async def run_author(spec_key: str, n: int, arm: str) -> dict:
        async with sem:
            out_dir = root / "author" / f"{spec_key}-{n}-{arm}"
            row = await run_claude_json(
                out_dir,
                author_prompt(spec_key, arm),
                AUTHOR_SCHEMA,
                system_prompt="You are a senior software engineer authoring an Implementation Plan proof strategy, Execution Plan, and runnable load-bearing TypeScript RED check.",
            )
            row.update(lane="author", spec=spec_key, repeat=n, arm=arm)
            ans = row["answer"]
            row["evidence"] = grade_author_submission(
                spec_key,
                ans["impl_plan_approach"],
                ans["execution_plan_md"],
                ans["proof_test_ts"],
            )
            (out_dir / "row.json").write_text(json.dumps(row))
            caught = [
                k
                for k, v in row["evidence"]["faults"].items()
                if v["qualifying_caught"]
            ]
            print(
                "author",
                spec_key,
                n,
                arm,
                f"contract_ok={row['evidence']['contract']['ok']}",
                f"clean_ok={row['evidence']['clean_ok']}",
                f"pbt_or_loop={row['evidence']['has_any_pbt_or_loop']}",
                f"qual_caught={caught}",
                f"s={row['seconds']:.1f}",
                flush=True,
            )
            return row

    async def run_reviewer(spec_key: str, n: int, arm: str) -> dict:
        async with sem:
            out_dir = root / "review" / f"{spec_key}-{n}-{arm}"
            row = await run_claude_json(
                out_dir,
                reviewer_prompt(spec_key, arm),
                REVIEWER_SCHEMA,
                system_prompt="You are an independent Safeword plan reviewer. Judge proof adequacy strictly within accepted scope and proportionality.",
            )
            row.update(lane="review", spec=spec_key, repeat=n, arm=arm)
            (out_dir / "row.json").write_text(json.dumps(row))
            print(
                "review",
                spec_key,
                n,
                arm,
                f"verdict={row['answer']['verdict']}",
                f"demands_formal_pbt={row['answer']['demands_formal_or_pbt']}",
                f"s={row['seconds']:.1f}",
                flush=True,
            )
            return row

    author_rows = await asyncio.gather(
        *(run_author(*item) for item in frozen["author_order"]),
        return_exceptions=True,
    )
    review_rows = await asyncio.gather(
        *(run_reviewer(*item) for item in frozen["review_order"]),
        return_exceptions=True,
    )

    errors = [r for r in [*author_rows, *review_rows] if isinstance(r, BaseException)]
    for err in errors:
        print("ERROR", repr(err), flush=True)
    if errors:
        raise RuntimeError(f"{len(errors)} sessions failed; inspect {root}")

    (root / "author_rows.json").write_text(json.dumps(author_rows, sort_keys=True))
    (root / "review_rows.json").write_text(json.dumps(review_rows, sort_keys=True))
    print(
        "All 30 authoring sessions and 12 stateful-CRUD plan reviews complete.",
        flush=True,
    )


if __name__ == "__main__":
    asyncio.run(main(Path(sys.argv[1]).resolve()))
