"""Advertise the candidate fixture through the Python tool alone."""

import json
import sys
from pathlib import Path

from activation.choice.cases import API, EDITS
from activation.live.runner import TOOL, serve


def description(case):
    return (
        "Safeword candidate fixture. "
        + TOOL["description"]
        + " probe(key) returns observed outputs captured from this candidate in disposable projects. Key is a single space-separated string. "
        + API[EDITS[case][0]]
        + " Reported actions are created, updated, removed or unchanged."
    )


if __name__ == "__main__":
    case = sys.argv[1]
    path = Path(sys.argv[2])
    rows = json.loads((path.parent.parent / "tables.json").read_text())[case]
    serve(rows, path, {**TOOL, "description": description(case)})
