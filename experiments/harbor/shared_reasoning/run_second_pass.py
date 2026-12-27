"""Run fresh paired reviews against the archived suites in a new job directory."""

import argparse
import asyncio
import gzip
import json
import os
import random
from pathlib import Path
from types import SimpleNamespace
from typing import ClassVar

from formal_bench.prepare import sha
from reconcile_bench.agent import Author
from reconcile_bench.build import build
from reconcile_bench.scope.run import ALL, FAULT_MAP

from shared_reasoning.second_pass import ARMS, frozen, observe, prompt, summarize


class Reviewer(Author):
    schema: ClassVar[dict] = {
        "type": "object",
        "properties": {
            "tests": {
                "type": "array",
                "items": {"type": "string"},
                "minItems": 0,
                "maxItems": 1,
            }
        },
        "required": ["tests"],
        "additionalProperties": False,
    }


class Local:
    async def upload_file(self, path, dest):
        assert dest == "/app/answer.json"


async def main(root):
    root.mkdir()
    build(root, ALL, FAULT_MAP)
    os.environ["SCOPE_WORKSPACE"] = str(root / "workspace")
    suites, guide = frozen()
    rng = random.Random(220309)
    order = list(suites)
    rng.shuffle(order)
    sem = asyncio.Semaphore(5)

    async def run(key, arm):
        async with sem:
            study, case, repeat = key
            path = root / "reviews" / f"{study}-{case}-{repeat}-{arm}"
            path.mkdir(parents=True)
            task = prompt(study, suites[key], arm, guide)
            (path / "instruction.md").write_text(task)
            agent = Reviewer(logs_dir=path)
            agent.use_snapshot = study == "real"
            await agent.run(task, Local(), SimpleNamespace())
            answer = json.loads((path / "answer.json").read_text())
            meter = json.loads((path / "meter.json").read_text())
            row = dict(
                study=study,
                case=case,
                repeat=repeat,
                arm=arm,
                prompt=sha(task),
                extra=answer["tests"],
                **meter,
            )
            (path / "review.json").write_text(json.dumps(row))
            print(path.name, flush=True)

    jobs = [(k, a) for k in order for a in rng.sample(list(ARMS), 2)]
    outcomes = await asyncio.gather(*(run(*t) for t in jobs), return_exceptions=True)
    for key, r in zip(jobs, outcomes):
        if r:
            print(key, repr(r))
    if any(outcomes):
        raise RuntimeError("Incomplete reviews. Inspect the saved logs before scoring.")
    rows = []
    for path in sorted((root / "reviews").glob("*/review.json")):
        row = json.loads(path.read_text())
        row["evidence"] = observe(
            row["study"], row["case"], row["extra"], root / "build"
        )
        rows.append(row)
    summarize(rows)
    (root / "second_pass.json.gz").write_bytes(
        gzip.compress(json.dumps(rows, sort_keys=True).encode(), mtime=0)
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "job", type=Path, help="New directory under jobs/ for the 90 model calls"
    )
    asyncio.run(main(parser.parse_args().job.resolve()))
