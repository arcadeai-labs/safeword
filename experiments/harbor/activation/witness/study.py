"""Collect Experiment 1 paired review screen with cache-invariant token and compliance tracking."""

import argparse
import asyncio
import json
import random
from pathlib import Path

from activation.live.study import collect
from activation.run import MODEL, copy_plugin, digest, snapshot
from activation.unaided.cases import REV
from activation.witness.cases import ARMS, CASES, REPEATS, brief
from activation.witness.controls import verify

HERE = Path(__file__).resolve().parent
SERVER = "activation.witness.shell"
TOOL = "mcp__lab__terminal"


async def main(root: Path, repeats: int = REPEATS):
    copy_plugin(root)
    verify(root)
    rng = random.Random(20261224)
    order = []
    for n in range(repeats):
        for case in rng.sample(list(CASES), len(CASES)):
            order.extend((case, n, arm) for arm in rng.sample(ARMS, len(ARMS)))
    frozen = {
        "revision": REV,
        "repeats": repeats,
        "order": order,
        "model": MODEL,
        "files": snapshot(root / "plugin"),
        "sources": {
            name: digest(HERE / name)
            for name in [
                "PLAN.md",
                "../unaided/box.py",
                "../unaided/shell.py",
                "../unaided/cases.py",
                "cases.py",
                "box.py",
                "shell.py",
                "controls.py",
                "study.py",
                "../live/study.py",
            ]
        },
        "briefs": {c: {a: brief(c, a) for a in ARMS} for c in CASES},
    }
    (root / "freeze.json").write_text(json.dumps(frozen))
    control = await collect(
        root,
        "maple",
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
                limit=300,
            )
            print("done", c, n, a, len(r["runs"]), r["error"], flush=True)

    results = await asyncio.gather(
        *(one(*key) for key in order), return_exceptions=True
    )
    assert snapshot(root / "plugin") == frozen["files"]
    if any(results):
        raise RuntimeError([repr(r) for r in results if r])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job", type=Path)
    parser.add_argument("--repeats", type=int, default=REPEATS)
    args = parser.parse_args()
    asyncio.run(main(args.job.resolve(), repeats=args.repeats))
