"""Run paired reviews on fixed drafts using the existing Safeword study harness."""

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from model import CASES, describe, hints

HERE = Path(__file__).resolve().parent
HARBOR = HERE.parents[1]
STUDY = (
    HARBOR.parents[1]
    / ".project/tickets/GT6JKR-bound-the-review-loop/scenario-contrasts"
)
sys.path.insert(0, str(STUDY))
import review
import screen

screen.cases = CASES


def draft(case, covered, assisted):
    data = CASES[case]
    title = data["job"]
    rule = f"Rule: change.OP1.R1 — {title}"
    fields = data["fields"]
    feature = f"""Feature: {title}

  @change.OP1.R1
  {rule}

    @surface.desk
    Scenario Outline: {title} after each press
      Given a fresh Desk session with <prior> already pressed in order
      When the operator presses <button> on Desk
      Then Desk shows """ + " and ".join(f"{f} <{f}>" for f in fields)
    rows = [["prior", "button", *fields]]
    for seq, values in data["rows"].items():
        rows.append(
            [describe(case, seq[:-1]), describe(case, seq[-1]), *values.split()]
        )
    widths = [max(map(len, column)) for column in zip(*rows, strict=True)]
    feature += "\n\n      Examples:\n"
    for row in rows:
        cells = [value.ljust(w) for value, w in zip(row, widths, strict=True)]
        feature += "        | " + " | ".join(cells) + " |\n"
    ledger = f"""# Test Definitions: {title}

Feature source: `features/change.feature`

## {rule}

### Scenario: {title} after each press

- [ ] RED
- [ ] GREEN
- [ ] REFACTOR
"""
    dimensions = (
        "# Dimensions\n\nR1 on Desk. Exercise both buttons at each position in "
        "one session through the outline. Check the displayed result of the last "
        "press in each row. Prior means the exact earlier button sequence in "
        "that session, starting with no presses.\n"
    )
    if covered:
        dimensions += "\n" + data["additional"] + "\n"
    if assisted:
        dimensions += "\n" + hints(case)
    return {
        "feature": feature,
        "ledger": ledger,
        "dimensions": dimensions,
        "question": "",
    }


def pair(job):
    output, live, case, covered, reviewer, reverse = job
    author = "codex" if reviewer == "claude" else "claude"
    for assisted in (reverse, not reverse):
        name = "-".join(
            [
                case,
                "covered" if covered else "gap",
                reviewer,
                "model" if assisted else "base",
            ]
        )
        doc = draft(case, covered, assisted)
        row = {"input": {k: screen.digest(v) for k, v in doc.items()}}
        start = time.monotonic()
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            root = folder / "desk"
            root.mkdir()
            meter = folder / reviewer
            usage = folder / "usage.jsonl"
            if live:
                shutil.copyfile(HARBOR / "review-meter.cjs", meter)
                meter.chmod(0o700)
                screen.save(
                    meter.with_suffix(".json"),
                    {
                        "executable": shutil.which(reviewer),
                        "provider": reviewer,
                        "usageFile": str(usage),
                    },
                )
                screen.env["PATH"] = str(folder) + os.pathsep + os.environ["PATH"]
            try:
                review.evaluate(row, doc, author, case, root, live)
            except (
                AssertionError,
                KeyError,
                OSError,
                ValueError,
                subprocess.SubprocessError,
            ) as exc:
                row["error"] = f"{type(exc).__name__}: {exc}"[:300]
            if usage.exists():
                row["meter"] = [json.loads(x) for x in usage.read_text().splitlines()]
        row["seconds"] = round(time.monotonic() - start, 2)
        screen.save(output / (name + ".json"), row)
        print(
            name,
            row.get("lint"),
            row.get("matches"),
            row.get("verified"),
            row.get("result", {}).get("status"),
            row.get("error", ""),
            flush=True,
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument(
        "--live", action="store_true", help="Make 16 native review calls"
    )
    args = parser.parse_args()
    args.output.mkdir(parents=True)
    jobs = [
        (args.output, args.live, case, covered, host, bool((i + j + covered) % 2))
        for i, case in enumerate(CASES)
        for j, host in enumerate(screen.hosts)
        for covered in [False, True]
    ]
    with ProcessPoolExecutor(max_workers=4) as pool:
        list(pool.map(pair, jobs))
