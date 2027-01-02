"""Complete the missing source-access conditions on frozen placement histories."""

import argparse
import asyncio
import gzip
import json
import os
import random
from pathlib import Path

from formal_bench.prepare import sha
from reconcile_bench.build import build
from reconcile_bench.scope.run import ALL, FAULT_MAP

from shared_reasoning.placement import validate
from shared_reasoning.run_placement import (
    CHAIN,
    DEPTH,
    GUIDE,
    POINTS,
    run_session,
    within_budget,
)
from shared_reasoning.second_pass import ARMS, read


def short_guide():
    lines = Path(__file__).with_name("short-plan.md").read_text().splitlines()
    return " ".join(line[2:] for line in lines if line.startswith("> "))


def snapshot(root):
    return {p.name: sha(p.read_text()) for p in (root / "workspace").iterdir()}


def assignments():
    index = validate(read("placement.json.gz")["trials"])
    for case in ALL:
        for repeat in range(3):
            history = [
                {
                    step: within_budget(
                        step, index[case, repeat, step, "baseline"]["answer"]
                    )
                }
                for step in CHAIN
            ]
            for step in POINTS:
                for arm in ARMS:
                    yield case, repeat, history[: DEPTH[step]], step, arm


async def collect(root, *, short=False):
    os.environ["SCOPE_WORKSPACE"] = str(root / "workspace")
    sem = asyncio.Semaphore(5)
    tasks = list(assignments())
    guide = short_guide() if short else GUIDE
    if short:
        tasks = [task for task in tasks if task[-1] == "guided"]
    random.Random(221207 if short else 221206).shuffle(tasks)

    async def run(case, repeat, history, step, arm):
        async with sem:
            return await run_session(
                root,
                case,
                repeat,
                history,
                step,
                arm,
                source=short or step != "implementation",
                guide=guide,
            )

    results = await asyncio.gather(
        *(run(*task) for task in tasks), return_exceptions=True
    )
    for result in results:
        if isinstance(result, BaseException):
            raise result
    data = {"snapshot": snapshot(root), "trials": results}
    if short:
        data["guide"] = guide
    with (root / ("short.json.gz" if short else "source.json.gz")).open("xb") as f:
        f.write(gzip.compress(json.dumps(data, sort_keys=True).encode(), mtime=0))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job", type=Path)
    parser.add_argument(
        "--short",
        action="store_true",
        help="Test just the short guide with source at all stages",
    )
    args = parser.parse_args()
    root = args.job.resolve()
    root.mkdir()
    build(root, ALL, FAULT_MAP)
    asyncio.run(collect(root, short=args.short))
