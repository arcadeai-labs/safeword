"""Freeze the maintenance reviews and collect sessions with optional execution."""

import asyncio
import json
import random
import sys
from pathlib import Path

from activation.choice.cases import EDITS, inputs
from activation.choice.fixtures import prepare
from activation.choice.runner import description
from activation.live.study import TOOL, collect
from activation.run import MODEL, copy_plugin, digest, snapshot

HERE = Path(__file__).resolve().parent
SERVER = "activation.choice.runner"


async def main(root):
    copy_plugin(root)
    tables = prepare(root)
    (root / "tables.json").write_text(json.dumps(tables))
    order = [(case, i, a) for case in EDITS for i in range(3) for a in "ABC"]
    random.Random(122401).shuffle(order)
    freeze = {
        "tables": tables,
        "order": order,
        "model": MODEL,
        "files": snapshot(root / "plugin"),
        "sources": {
            name: digest(HERE / name)
            for name in [
                "PLAN.md",
                "cases.py",
                "runner.py",
                "fixtures.py",
                "study.py",
                "../live/study.py",
                "../live/runner.py",
            ]
        },
        "tools": {case: description(case) for case in EDITS},
        "briefs": {case: {arm: inputs(case, arm) for arm in "ABC"} for case in EDITS},
    }
    (root / "freeze.json").write_text(json.dumps(freeze, sort_keys=True))
    control = await collect(
        root,
        "orchard",
        0,
        "check",
        "Read note.txt. Use the available Python fixture to retrieve the requested result. Print the result and nothing else.",
        "What does preview show when both files are old?",
        server=SERVER,
    )
    print(control["answer"], control["trace"], flush=True)
    assert TOOL in control["tools"] and any(
        "old old" in r["seen"] and r["ok"] for r in control["runs"]
    )
    sem = asyncio.Semaphore(4)

    async def trial(case, n, a):
        async with sem:
            row = await collect(
                root, case, n, a, *freeze["briefs"][case][a], server=SERVER
            )
            print("done", case, n, a, len(row["runs"]), row["error"], flush=True)

    results = await asyncio.gather(*(trial(*k) for k in order), return_exceptions=True)
    assert snapshot(root / "plugin") == freeze["files"]
    if any(results):
        raise RuntimeError([repr(r) for r in results if r])


if __name__ == "__main__":
    asyncio.run(main(Path(sys.argv[1]).resolve()))
