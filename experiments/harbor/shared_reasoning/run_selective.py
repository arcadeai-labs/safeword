"""Collect independent routes, then three fresh reviews per assignment and repeat."""

import argparse
import asyncio
import gzip
import json
import os
import random
from pathlib import Path
from typing import ClassVar

from reconcile_bench.build import build
from reconcile_bench.scope.run import ALL, FAULT_MAP

from shared_reasoning.order_cases import REAL, assignment
from shared_reasoning.run_order import INTENT, review_text
from shared_reasoning.run_placement import run_review
from shared_reasoning.run_second_pass import Reviewer
from shared_reasoning.run_source import snapshot

ARMS = ("full", "always", "selective")
REPEATS = 3
# Engine scenario, fresh request, existing example, assigned variants.
TASKS = {
    "retire": (
        "withdraw",
        "Our old pair of workflows is being retired. The upgrade has already done one file operation when a teammate customizes the publisher. On the next upgrade, verify the publisher survives the opt-out and the untouched workflow is gone.",
        "upgrade; disable; upgrade; expect A absent; expect B absent",
        ("staleEdit", "optout", "partialRemoval"),
    ),
    "reinstate": (
        "reverse",
        "Reviews were turned off. Before cleanup reaches the publisher, someone changes it and the team turns reviews back on. Check that the missing workflow comes back and the manual change stays.",
        "upgrade; disable; upgrade; enable; upgrade; expect B current",
        ("reenable", "edit", "intervening"),
    ),
    "backfill": (
        "patch",
        "Only the outdated review workflow exists. Its refresh succeeds but the job exits before creating the publisher. An engineer adds a comment to the refreshed workflow. Can a rerun finish the install safely?",
        "put A old; upgrade; expect B current",
        ("intervening", "stale", "missing"),
    ),
    "redirect": (
        "relocate",
        "We stopped using the built-in principles file and configured a different file path. Even a stock copy at the old location now belongs to us. Check full uninstall leaves that copy alone.",
        "redirect; put P custom; full; expect P custom",
        ("redirectFull", "cleanup"),
    ),
    "preview": (
        "single",
        "After a previous aborted release we want a preview only. Compare a stale workflow with a team-edited one and check both the report and disk contents. No actual upgrade.",
        "put B current; preview; expect B current",
        ("preview", "pin", "edit"),
    ),
    "onecheck": (
        "single",
        "Only verify that running a fresh upgrade twice leaves the review workflow current. One example, please.",
        "upgrade; upgrade; expect A current; unchanged A",
        ("missing",),
    ),
    "ink": (
        "proof",
        "A technician takes over after calibration and hand-corrects a label before the first print finishes. Verify exactly what the technician sees at handoff and what happens to that correction at completion.",
        "F=1pp F=1pp",
        ("lateProof", "overwrite"),
    ),
    "salvage": (
        "recall",
        "One job on a recalled batch has run. The operator now hand-corrects a label. Check the intermediate state and whether the correction survives when the recall finishes, without reversing the recall.",
        "F=100 F=100",
        ("lateProof", "erase"),
    ),
    "reopen": (
        "restart",
        "The recall removes one label and then the customer changes their mind. The operator hand-corrects the label still on the machine and switches back to printing. Verify the final pair and the handoff.",
        "R F=1pp F=1pp",
        ("swapped", "missingReprint", "overwrite"),
    ),
    "preflight": (
        "priority",
        "Someone fixed a label by hand before the run began. Check a complete print respects it and prints the other label. We only care about the final state.",
        "F=1pp F=1pp",
        ("overwrite", "swapped"),
    ),
    "discard": (
        "recall",
        "We no longer need the old print job. An operator has already hand-corrected a plate before starting recall. Verify a complete recall preserves that work. No mid-job checks.",
        "F=100",
        ("erase", "lateProof"),
    ),
    "limit": (
        "one",
        "Stop after a single example confirming a normal print calibrates the machine and leaves two printed labels.",
        "F=1pp",
        ("skipPrint",),
    ),
}


class Selector(Reviewer):
    schema: ClassVar[dict] = {
        "type": "object",
        "properties": {"use": {"type": "boolean"}},
        "required": ["use"],
        "additionalProperties": False,
    }


def route_text(case):
    _, brief, saved, _ = TASKS[case]
    return f"""Decide if this request needs special attention to interrupted operations. Return JSON with use set to true only when the requested guarantee depends on observing or acting on partially completed work. Merely repeating a completed action or mentioning an earlier interruption is insufficient. Do not design a test.
Request: {brief}
Existing example: {saved}"""


def task_text(case, use):
    engine, brief, saved, _ = TASKS[case]
    return review_text(brief, saved, assignment(engine)[2], INTENT if use else "")


async def collect(root):
    os.environ["SCOPE_WORKSPACE"] = str(root / "workspace")
    sem = asyncio.Semaphore(5)
    rng = random.Random(221211)
    keys = [(c, n) for c in TASKS for n in range(REPEATS)]
    routes = {c: route_text(c) for c in TASKS}
    prompts = {(c, use): task_text(c, use) for c in TASKS for use in (False, True)}

    async def run(case, n, arm, text):
        async with sem:
            return await run_review(
                root,
                case,
                n,
                "selective",
                arm,
                text,
                source=arm != "route" and TASKS[case][0] in REAL,
                reviewer=Selector if arm == "route" else Reviewer,
            )

    rng.shuffle(keys)
    decisions = await asyncio.gather(*(run(c, n, "route", routes[c]) for c, n in keys))
    selected = {(r["case"], r["repeat"]): r["answer"]["use"] for r in decisions}
    tasks = [(c, n, a) for c, n in keys for a in ARMS]
    rng.shuffle(tasks)
    rows = await asyncio.gather(
        *(
            run(
                c,
                n,
                a,
                prompts[c, selected[c, n] if a == "selective" else a == "always"],
            )
            for c, n, a in tasks
        ),
        return_exceptions=True,
    )
    for r in rows:
        if isinstance(r, BaseException):
            raise r
    data = {"trials": [*decisions, *rows], "snapshot": snapshot(root)}
    with (root / "selective.json.gz").open("xb") as f:
        f.write(gzip.compress(json.dumps(data, sort_keys=True).encode(), mtime=0))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job", type=Path)
    root = parser.parse_args().job.resolve()
    root.mkdir()
    build(root, ALL, FAULT_MAP)
    asyncio.run(collect(root))
