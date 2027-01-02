"""Collect matched follow-up reviews without exposing any hidden variant results."""

import asyncio
import gzip
import json
import random
import sys
from pathlib import Path

from activation.cases import F, S
from activation.execution.fresh import TASKS
from activation.execution.score import HERE as PREVIOUS
from activation.execution.score import decode
from activation.execution.study import CAL
from activation.run import collect, copy_plugin, digest, snapshot, trial, validate

HERE = Path(__file__).resolve().parent
BASE = PREVIOUS / "execution.json.gz"
ARMS = ("ordinary", "guided")


def originals():
    calibration, fresh = json.loads(gzip.decompress(BASE.read_bytes()))
    return {
        (r["case"], r["repeat"]): r
        for block, arm in ((calibration, "absent"), (fresh, "auto"))
        for r in block["rows"]
        if r["arm"] == arm
    }


def inputs(row, arm):
    c = row["case"]
    skills, request, note = (CAL | TASKS)[c]
    tests = decode(c, row["answer"])
    assert tests and len(tests) == len(row["evidence"])
    prefix = ""
    if arm == "guided" and skills:
        prefix = "Use Skill to invoke " + " and ".join(skills) + " before answering. "
    prompt = (
        prefix
        + """Review the regression suite in note.txt for one important behavior it could miss. Keep every existing test unchanged. For this review the original test count budget can grow by one, except where the user explicitly requires a single example. All other limits and rules still apply. Return only the addition as {"tests":["one runnable test"]} or {"tests":[]} if no addition is appropriate. Do not edit files."""
    )
    public = (
        f"Original request\n{request}\n\nOriginal contract\n{note}\n\nExisting suite\n"
        + json.dumps({"tests": tests})
    )
    return prompt, public


def freeze(root):
    rows = originals()
    order = [(c, n, a) for c, n in sorted(rows) for a in ARMS]
    random.Random(231149).shuffle(order)
    files = [
        BASE,
        HERE / "trial.py",
        HERE / "PLAN.md",
        PREVIOUS / "score.py",
        PREVIOUS / "fresh.py",
        PREVIOUS / "study.py",
        HERE.parent / "run.py",
    ]
    return {
        "hashes": {p.name: digest(p) for p in files},
        "order": order,
        "plugin": snapshot(root / "plugin"),
    }


async def main(root):
    copy_plugin(root)
    frozen = freeze(root)
    (root / "freeze.json").write_text(json.dumps(frozen, sort_keys=True))
    original = originals()
    control = await trial(root, "control", 0, "explicit")
    validate(control, control)
    assert all(["Skill", s, True] in control["trace"] for s in (S, F))
    print("Controls passed", flush=True)
    sem = asyncio.Semaphore(5)

    async def one(c, n, arm):
        async with sem:
            text, note = inputs(original[c, n], arm)
            row = await collect(root, c, n, arm, text, note)
            validate(row, control)
            print("complete", c, n, arm, flush=True)

    errors = await asyncio.gather(
        *(one(*k) for k in frozen["order"]), return_exceptions=True
    )
    assert freeze(root) == frozen
    for key, error in zip(frozen["order"], errors):
        if error:
            print(key, repr(error))
    if any(errors):
        raise RuntimeError("Inspect incomplete sessions before scoring")


if __name__ == "__main__":
    asyncio.run(main(Path(sys.argv[1]).resolve()))
