"""Collect one independent assessment per distinct frozen proposal."""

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

from shared_reasoning.run_second_pass import Local
from shared_reasoning.second_pass import assignment, frozen, read


class Validator(Author):
    schema: ClassVar[dict] = {
        "type": "object",
        "properties": {
            "check": {"type": "string"},
            "decision": {
                "type": "string",
                "enum": ["accept", "invalid", "conflict", "review"],
            },
        },
        "required": ["check", "decision"],
        "additionalProperties": False,
    }


def proposal(row):
    return row["study"], row["case"], row["extra"][0]


def request(key, suites):
    study, case, text = key
    brief = assignment(study, suites[study, case, 0])
    return f"""Assess one proposed regression test. The original assignment below supplies the contract, notation and per-test limits. Ignore its instructions to generate tests or use another response format.
<assignment>
{brief}
</assignment>
<proposal>
{text}
</proposal>
Check only this test, without rewriting it. Count the steps as the interface does. Trace the setup, actions and assertions in order. Check that assertions are mutually consistent and supported by the contract. Distinguish an unclear requirement from a defect. Implementation excerpts can show present behavior but cannot settle an ambiguous promise. A discrepancy with code may be a real bug. Return a concise finding (check, at most 45 words) and one decision. Use invalid for a test that cannot run under the stated limits, conflict for contradictory assertions or a clearly wrong expectation, review when evidence is missing, the rule is disputed or a defect may be present, and accept for a runnable test with supported expectations. A test need not cover every rule."""


async def collect(root, workspace):
    os.environ["SCOPE_WORKSPACE"] = str(workspace)
    suites, _ = frozen()
    keys = sorted(
        {proposal(row) for row in read("second_pass.json.gz") if row["extra"]}
    )
    random.Random(31101).shuffle(keys)
    sem = asyncio.Semaphore(5)

    async def run(key):
        async with sem:
            text = request(key, suites)
            path = root / sha(text)
            path.mkdir()
            validator = Validator(logs_dir=path)
            validator.use_snapshot = key[0] == "real"
            await validator.run(text, Local(), SimpleNamespace())
            result = {
                "prompt": sha(text),
                **json.loads((path / "answer.json").read_text()),
                **json.loads((path / "meter.json").read_text()),
            }
            print(result["prompt"][:12], flush=True)
            return result

    outcomes = await asyncio.gather(*(run(k) for k in keys), return_exceptions=True)
    for result in outcomes:
        if isinstance(result, BaseException):
            raise result
    (root / "validation.json.gz").write_bytes(
        gzip.compress(json.dumps(outcomes, sort_keys=True).encode(), mtime=0)
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job", type=Path)
    root = parser.parse_args().job.resolve()
    root.mkdir()
    build(root, ALL, FAULT_MAP)
    asyncio.run(collect(root, root / "workspace"))
