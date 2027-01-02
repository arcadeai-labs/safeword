"""Freeze the maintenance screen and run reviews in isolated read-only workspaces."""

import asyncio
import json
import random
import sys
from pathlib import Path

from reconcile_bench.build import build

from activation.cases import REPEATS, S
from activation.maintenance.checks import controls
from activation.maintenance.fixtures import API, BRIEFS, FACTORS, TASKS
from activation.mapping.study import MAPPING
from activation.run import collect, copy_plugin, digest, snapshot, trial, validate

HERE = Path(__file__).resolve().parent
ARMS = "ABCD"


def inputs(c, a):
    prefix = ""
    if c != "limit":
        if a in "BC":
            prefix = f"Use Skill to invoke {S} before answering. "
        if a in "CD":
            prefix += MAPPING
    prompt = (
        prefix
        + """Review the maintenance tests in note.txt. Preserve all saved tests. If permitted, propose at most one runnable additional scenario for an important gap in the requested behavior. Return only a JSON object with two string keys, "test" (one literal command sequence in the saved notation without a number, or empty to abstain) and "why" (a short explanation). Do not modify files."""
    )
    brief, tests = TASKS[c]
    note = f"Request\n{brief}\n\n{API}\nSaved tests (independent)\n" + "\n".join(tests)
    return prompt, note


def freeze(root):
    order = [(c, n, a) for c in TASKS for n in range(REPEATS) for a in ARMS]
    random.Random(231223).shuffle(order)
    sources = [
        HERE / f for f in ("fixtures.py", "checks.py", "study.py", "PLAN.md")
    ] + [HERE.parent / "run.py"]
    return {
        "order": order,
        "plugin": snapshot(root / "plugin"),
        "files": {p.name: digest(p) for p in sources},
        "inputs": {c: {a: inputs(c, a) for a in ARMS} for c in TASKS},
        "faults": FACTORS,
    }


async def main(root):
    copy_plugin(root)
    frozen = freeze(root)
    (root / "freeze.json").write_text(json.dumps(frozen, sort_keys=True))
    build(root, BRIEFS, FACTORS)
    checks = controls(root / "build")
    (root / "checked.json").write_text(json.dumps(checks, sort_keys=True))
    control = await trial(root, "control", 0, "explicit")
    validate(control, control)
    assert ["Skill", S, True] in control["trace"]
    print("Controls passed", flush=True)
    sem = asyncio.Semaphore(5)

    async def one(c, n, a):
        async with sem:
            row = await collect(root, c, n, a, *inputs(c, a))
            validate(row, control)
            print("complete", c, n, a, flush=True)

    errors = await asyncio.gather(
        *(one(*k) for k in frozen["order"]), return_exceptions=True
    )
    assert freeze(root) == frozen
    for k, error in zip(frozen["order"], errors):
        if error:
            print(k, repr(error))
    if any(errors):
        raise RuntimeError("Check incomplete sessions")


if __name__ == "__main__":
    asyncio.run(main(Path(sys.argv[1]).resolve()))
