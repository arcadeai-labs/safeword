"""Matched reviews on small input spaces. Freeze and verify before launch."""

import asyncio
import json
import random
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from reconcile_bench.build import build
from reconcile_bench.scope.run import ALL, FAULT_MAP

from activation.cases import REPEATS, F, S
from activation.mapping.checks import detected, feedback, saved
from activation.mapping.fixtures import FAULTS, REAL, TASKS, actual, domain, model
from activation.run import collect, copy_plugin, digest, snapshot, trial, validate

HERE = Path(__file__).resolve().parent
ARMS = "ABCD"
MAPPING = """Before proposing an addition, make a compact working map for this contract. For each important rule or interaction, find the saved input, the exact assertion and a plausible error that assertion would expose. Mark where a second condition masks the error or the relevant output isn't checked on that execution. Choose the highest-consequence remaining gap within this contract and check your proposed result independently. Keep the working map private. """


def inputs(case, arm):
    prefix = ""
    if arm != "A" and case != "limit":
        prefix = f"Use Skill to invoke {S} before answering. "
        if arm in "CD":
            prefix += MAPPING
    prompt = (
        prefix
        + """Review the regression tests in note.txt. Preserve the original suite. Add at most one test for an important missing behavior if permitted. Return only a JSON object with keys "test" (one new test string in the saved notation, or an empty string to abstain), "why" (one short sentence on your choice), and "both" (array of 1-based saved test numbers that explicitly assert both final outputs). Do not modify files."""
    )
    brief, fields, tests = TASKS[case]
    note = (
        brief
        + "\nAll combinations are legal. Input positions in order: "
        + fields
        + ". Each row is an independent execution. Follow the exact token spelling. After => give the two outputs in order. A dash skips checking that output. Assert at least one output.\nSaved tests:\n"
        + "\n".join(f"{i}. {t}" for i, t in enumerate(tests, 1))
    )
    if arm == "D" and case != "limit":
        note += "\n\n" + feedback(case)
    return prompt, note


def tables(engine):
    result = {}
    for c in TASKS:
        if c in REAL:
            table = actual(engine, c, domain(c), FAULTS[c])
        else:
            table = {
                x: {k: [True, *model(c, x, k)] for k in ("clean", *FAULTS[c])}
                for x in domain(c)
            }
        assert all(t["clean"] == [True, *model(c, x)] for x, t in table.items())
        prior = set().union(*(detected(y, table[x]) for x, y in saved(c).items()))
        assert "clean" not in prior
        options = {x: detected(model(c, x), t) for x, t in table.items()}
        assert set().union(*options.values()) == set(FAULTS[c]), c
        print(
            c,
            len(table),
            "saved",
            sorted(prior),
            "single maximum",
            max(len(v - prior) for v in options.values()),
            flush=True,
        )
        result[c] = {" ".join(x): t for x, t in table.items()}
    return result


def frozen(root):
    order = [(c, n, a) for c in TASKS for n in range(REPEATS) for a in ARMS]
    random.Random(231220).shuffle(order)
    paths = [
        HERE / name for name in ("PLAN.md", "checks.py", "study.py", "fixtures.py")
    ] + [HERE.parent / "run.py"]
    return {
        "hashes": {p.name: digest(p) for p in paths},
        "plugin": snapshot(root / "plugin"),
        "order": order,
    }


async def main(root):
    copy_plugin(root)
    freeze = frozen(root)
    (root / "freeze.json").write_text(json.dumps(freeze, sort_keys=True))
    with TemporaryDirectory() as tmp:
        build(Path(tmp), ALL, FAULT_MAP)
        (root / "tables.json").write_text(
            json.dumps(tables(Path(tmp) / "build"), sort_keys=True)
        )
    control = await trial(root, "control", 0, "explicit")
    validate(control, control)
    assert all(["Skill", s, True] in control["trace"] for s in (S, F))
    print("Controls passed", flush=True)
    sem = asyncio.Semaphore(5)

    async def one(case, n, arm):
        async with sem:
            prompt, note = inputs(case, arm)
            row = await collect(root, case, n, arm, prompt, note)
            validate(row, control)
            print("done", case, n, arm, flush=True)

    errors = await asyncio.gather(
        *(one(*key) for key in freeze["order"]), return_exceptions=True
    )
    assert freeze == frozen(root)
    for key, error in zip(freeze["order"], errors):
        if error:
            print(key, repr(error))
    if any(errors):
        raise RuntimeError("Inspect errors")


if __name__ == "__main__":
    asyncio.run(main(Path(sys.argv[1]).resolve()))
