"""Run matched fresh reviews with and without the final action-order reminder."""

import argparse
import asyncio
import gzip
import json
import os
import random
from pathlib import Path

from reconcile_bench.build import build
from reconcile_bench.scope.run import ALL, FAULT_MAP

from shared_reasoning.order_cases import CASES, REAL, assignment
from shared_reasoning.run_placement import GUIDE, run_review
from shared_reasoning.run_source import short_guide, snapshot

ARMS = ("full", "reminder")
REPEATS = 4


def instruction_from_plan(name):
    lines = Path(__file__).with_name(f"{name}-plan.md").read_text().splitlines()
    (sentence,) = [line[2:] for line in lines if line.startswith("> ")]
    return sentence


REMINDER = instruction_from_plan("order")
assert REMINDER in short_guide()
PAUSE = instruction_from_plan("pause")
INTENT = instruction_from_plan("intent")
GUIDANCE = {"order": REMINDER, "pause": PAUSE, "intent": INTENT}


def trial_flags(parser):
    options = parser.add_mutually_exclusive_group()
    for name, purpose in (
        ("pause", "Detect a missed pause"),
        ("intent", "Detect a missed pause and preserve the original behavior"),
    ):
        options.add_argument(
            "--" + name, action="store_const", const=name, dest="trial", help=purpose
        )
    parser.set_defaults(trial="order")


def prompt(case, arm, reminder=REMINDER):
    return review_text(*assignment(case), reminder if arm == "reminder" else "")


def review_text(brief, saved, contract, suffix):
    task = f"""Review this request and its saved example.
Request: {brief}
Test interface:
{contract}

Saved example: {saved}
Keep the saved example. Do not repeat or replace it. Look for one consequential missing case within the request. Return JSON with a tests array of zero or one additional examples in the same notation, starting from a fresh state. If the user wants only one example, the saved check suffices, or the expectation is uncertain, return an empty list. Follow this guide within those constraints.
{GUIDE}"""
    return task + ("\n\n" + suffix if suffix else "")


async def collect(root, *, trial="order"):
    os.environ["SCOPE_WORKSPACE"] = str(root / "workspace")
    sem = asyncio.Semaphore(5)
    tasks = [(case, n, arm) for case in CASES for n in range(REPEATS) for arm in ARMS]
    reminder = GUIDANCE[trial]
    random.Random({"order": 221208, "pause": 221209, "intent": 221210}[trial]).shuffle(
        tasks
    )
    prompts = {
        (case, arm): prompt(case, arm, reminder) for case in CASES for arm in ARMS
    }

    async def run(case, n, arm):
        async with sem:
            return await run_review(
                root, case, n, "order", arm, prompts[case, arm], source=case in REAL
            )

    rows = await asyncio.gather(*(run(*task) for task in tasks), return_exceptions=True)
    for row in rows:
        if isinstance(row, BaseException):
            raise row
    data = {"snapshot": snapshot(root), "trials": rows, "reminder": reminder}
    with (root / "order.json.gz").open("xb") as f:
        f.write(gzip.compress(json.dumps(data, sort_keys=True).encode(), mtime=0))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job", type=Path)
    trial_flags(parser)
    args = parser.parse_args()
    root = args.job.resolve()
    root.mkdir()
    build(root, ALL, FAULT_MAP)
    asyncio.run(collect(root, trial=args.trial))
