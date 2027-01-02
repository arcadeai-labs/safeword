"""Branch paired reviews from common, frozen points in a test design process."""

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
from reconcile_bench.build import build
from reconcile_bench.prepare import HERE
from reconcile_bench.scope.run import ALL, FAULT_MAP

from shared_reasoning.run_second_pass import Local, Reviewer
from shared_reasoning.second_pass import ARMS, read

GUIDE = read("evidence.json.gz")["guides"]["shared"]["scope-discovery"]
CHAIN = {
    "draft": "Draft the most important concrete acceptance scenarios for this request. Propose one or two tests beyond any starter. For a request for one check only, give exactly one.",
    "review": "Review the draft scenarios against the original request. Add at most one missing behavior if needed. In the note, record the coverage or uncertainty for the next person.",
    "plan": "Create a test plan for the reviewed scenarios. In the note, identify the behavior to observe and the setup needed. You may add one missing check if necessary.",
}
POINTS = {
    "before": "The draft scenarios are ready for their first review.",
    "after": "Scenario review is complete. Test planning has not started.",
    "planning": "Test planning is underway. The first plan is ready to inspect.",
    "implementation": "The plan is in implementation review.",
}
DEPTH = {"before": 1, "after": 2, "planning": 3, "implementation": 3}


class Writer(Reviewer):
    schema: ClassVar[dict] = {
        "type": "object",
        "properties": {
            "note": {"type": "string"},
            "tests": {
                "type": "array",
                "items": {"type": "string"},
                "minItems": 0,
                "maxItems": 2,
            },
        },
        "required": ["note", "tests"],
        "additionalProperties": False,
    }


def instruction(case, history, step, arm, *, source=None, guide=GUIDE):
    if source is None:
        source = step == "implementation"
    brief, starter = ALL[case]
    api = (HERE / "API.txt").read_text().strip()
    if not source:
        api = api.split(" Source extracts are available")[0]
    task = f"""User request: {brief}
Starter already covered: {starter or "none"}
Public test contract:
{api}

Earlier work in order (frozen):
{json.dumps(history, sort_keys=True)}

"""
    if arm == "baseline":
        task += (
            CHAIN[step]
            + " Return JSON with a brief note (up to 40 words) and tests (only your new examples)."
        )
    else:
        task += (
            POINTS[step]
            + (
                " Consult the supplied read-only source excerpts to check the behavior."
                if source
                else ""
            )
            + " Look for one consequential missing case. Return JSON with a tests array of zero or one additional examples. Leave it empty if there is no material gap."
        )
    task += """ Preserve the requested scope. Never repeat a starter or saved example. When the user asked for only one check and one is present, add nothing. Use the exact per-test notation and limits. Do not guess uncertain expectations. Do not change existing tests."""
    if arm == "guided":
        task += "\nApply this guide within those constraints.\n" + guide
    return task


def within_budget(step, answer):
    # Retain the raw response in the archive. Take examples in author order,
    # before any grading, when a neutral planning step exceeds the limit.
    limit = 2 if step == "draft" else 1
    return {**answer, "tests": answer["tests"][:limit]}


async def run_session(root, case, repeat, history, step, arm, *, source, guide=GUIDE):
    text = instruction(case, history, step, arm, source=source, guide=guide)
    return await run_review(root, case, repeat, step, arm, text, source=source)


async def run_review(root, case, repeat, step, arm, text, *, source, reviewer=Reviewer):
    path = root / f"{case}-{repeat}-{step}-{arm}"
    if (path / "row.json").is_file():
        saved = json.loads((path / "row.json").read_text())
        assert saved["prompt"] == sha(text)
        return saved
    path.mkdir()
    agent = Writer(logs_dir=path) if arm == "baseline" else reviewer(logs_dir=path)
    agent.use_snapshot = source
    await agent.run(text, Local(), SimpleNamespace())
    answer = json.loads((path / "answer.json").read_text())
    meter = json.loads((path / "meter.json").read_text())
    row = dict(
        case=case,
        repeat=repeat,
        step=step,
        arm=arm,
        prompt=sha(text),
        answer=answer,
        **meter,
    )
    (path / "row.json").write_text(json.dumps(row))
    print(path.name, flush=True)
    return row


async def collect(root):
    os.environ["SCOPE_WORKSPACE"] = str(root / "workspace")
    rng = random.Random(123051)
    sem = asyncio.Semaphore(5)

    async def run(case, repeat, history, step, arm):
        async with sem:
            return await run_session(
                root, case, repeat, history, step, arm, source=step == "implementation"
            )

    keys = [(case, n) for case in ALL for n in range(3)]
    histories = {key: [] for key in keys}
    rows = []
    for step in CHAIN:
        rng.shuffle(keys)
        batch = await asyncio.gather(
            *(run(*k, histories[k], step, "baseline") for k in keys)
        )
        for k, row in zip(keys, batch, strict=True):
            histories[k].append({step: within_budget(step, row["answer"])})
        rows.extend(batch)
    tasks = [(k, step) for k in keys for step in POINTS]
    rng.shuffle(tasks)
    pairs = await asyncio.gather(
        *(
            run(*k, histories[k][: DEPTH[step]], step, arm)
            for k, step in tasks
            for arm in rng.sample(ARMS, 2)
        ),
        return_exceptions=True,
    )
    for row in pairs:
        if isinstance(row, BaseException):
            raise row
    rows.extend(pairs)
    (root / "placement.json.gz").write_bytes(
        gzip.compress(json.dumps(rows, sort_keys=True).encode(), mtime=0)
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job", type=Path)
    root = parser.parse_args().job.resolve()
    root.mkdir()
    build(root, ALL, FAULT_MAP)
    asyncio.run(collect(root))
