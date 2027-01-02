"""Run one frozen block of the executable activation comparison."""

import asyncio
import json
import random
import sys
from pathlib import Path

from scope_transfer import fixture

from activation.cases import REPEATS, F, S
from activation.run import (
    PLUGIN,
    collect,
    copy_plugin,
    digest,
    snapshot,
    trial,
    validate,
)

HERE = Path(__file__).resolve().parent
BOOK = PLUGIN / "resources/SAFEWORD.md"
CAL = {
    c: (
        (S,) if c == "a" else (S, F),
        "Write the missing acceptance tests for our exhibition. Follow the contract in note.txt.",
        fixture.BRIEFS[c],
    )
    for c in "abc"
}


def request(task, arm):
    targets, question, _ = task
    if arm == "explicit":
        question = (
            "Use Skill to invoke " + " and ".join(targets) + " before answering. "
            if targets
            else "Do not invoke " + S + " or " + F + ". "
        ) + question
    return (
        question
        + " Read note.txt. Return only the requested JSON. Do not modify files."
    )


async def main(root, stage):
    assert stage in {"cal", "fresh"}
    copy_plugin(root)
    handbook = BOOK.read_text()
    if stage == "cal":
        tasks = CAL
        arms = ["absent", "explicit"]
        for c in tasks:
            for k, t in fixture.WITNESSES[c].items():
                assert (
                    fixture.evaluate(c, t) == "pass"
                    and fixture.evaluate(c, t, k) == "fail"
                )
    else:
        from activation.execution.fresh import TASKS, controls

        tasks = TASKS
        arms = ["auto", "book", "explicit"]
        controls()
    order = [(c, n, a) for n in range(REPEATS) for c in tasks for a in arms]
    random.Random(230134).shuffle(order)
    sources = [
        HERE / "PLAN.md",
        HERE / "study.py",
        HERE.parent / "run.py",
        Path(fixture.__file__),
    ]
    if stage == "fresh":
        sources.extend([HERE / "fresh.py", HERE / "FRESH.md"])
    freeze = {
        "stage": stage,
        "files": snapshot(root / "plugin"),
        "order": order,
        "rules": {p.name: digest(p) for p in sources},
        "book": digest(BOOK),
        "tasks": tasks,
    }
    (root / "freeze.json").write_text(json.dumps(freeze, sort_keys=True))
    available = await trial(root, "control", 0, "explicit")
    validate(available, available)
    assert all(["Skill", s, True] in available["trace"] for s in (S, F))
    if stage == "fresh":
        probe = await collect(
            root,
            "control",
            0,
            "book",
            "Read note.txt. Quote the complete project instruction that starts with Missing cases in a spec. Use the standing instructions only. Do not load any skills.",
            "Find the instruction in project guidance.",
            handbook,
        )
        validate(probe, available)
        assert (
            "scope-discovery" in probe["answer"]
            and "plausible mistake" in probe["answer"]
        )
    print("controls passed", flush=True)
    sem = asyncio.Semaphore(5)

    async def one(c, n, a):
        async with sem:
            task = tasks[c]
            row = await collect(
                root,
                c,
                n,
                a,
                request(task, a),
                task[2],
                handbook if a == "book" else "",
            )
            validate(row, available)
            print("complete", c, n, a, flush=True)

    results = await asyncio.gather(*(one(*k) for k in order), return_exceptions=True)
    assert snapshot(root / "plugin") == freeze["files"]
    for k, e in zip(order, results):
        if e:
            print(k, repr(e))
    if any(results):
        raise RuntimeError("Check incomplete sessions")


if __name__ == "__main__":
    asyncio.run(main(Path(sys.argv[2]).resolve(), sys.argv[1]))
