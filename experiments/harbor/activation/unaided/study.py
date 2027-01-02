"""Collect a frozen, paired review screen."""

import asyncio
import json
import random
import sys
from pathlib import Path

from activation.live.study import collect
from activation.run import MODEL, copy_plugin, digest, snapshot
from activation.unaided.cases import CASES, REV, brief
from activation.unaided.controls import verify

HERE = Path(__file__).resolve().parent
SERVER = "activation.unaided.shell"
TOOL = "mcp__lab__terminal"


async def main(root):
    copy_plugin(root)
    verify(root)
    order = [(case, 0, a) for case in CASES for a in "ABC"]
    random.Random(245381).shuffle(order)
    frozen = {
        "revision": REV,
        "order": order,
        "model": MODEL,
        "files": snapshot(root / "plugin"),
        "sources": {
            name: digest(HERE / name)
            for name in [
                "PLAN.md",
                "box.py",
                "cases.py",
                "controls.py",
                "study.py",
                "shell.py",
                "../live/study.py",
            ]
        },
        "briefs": {c: {a: brief(c, a) for a in "ABC"} for c in CASES},
    }
    (root / "freeze.json").write_text(json.dumps(frozen))
    control = await collect(
        root,
        "cedar",
        0,
        "check",
        "Use the terminal to write a file named check.ts with console.log(6*7), then in another terminal call run bun check.ts and return the resulting number.",
        "Use the terminal to write a file named check.ts with console.log(6*7), then in another terminal call run bun check.ts and return the resulting number.",
        server=SERVER,
        tool=TOOL,
    )
    assert "42" in control["answer"] and "check.ts" in control["runs"][-1]["files"], (
        control["answer"]
    )
    print("control passed", flush=True)
    sem = asyncio.Semaphore(4)

    async def one(c, n, a):
        async with sem:
            r = await collect(
                root,
                c,
                n,
                a,
                *frozen["briefs"][c][a],
                server=SERVER,
                tool=TOOL,
                limit=240,
            )
            print("done", len(r["runs"]), r["error"], flush=True)

    results = await asyncio.gather(
        *(one(*key) for key in order), return_exceptions=True
    )
    assert snapshot(root / "plugin") == frozen["files"]
    if any(results):
        raise RuntimeError([repr(r) for r in results if r])


if __name__ == "__main__":
    asyncio.run(main(Path(sys.argv[1]).resolve()))
