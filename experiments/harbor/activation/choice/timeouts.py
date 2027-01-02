"""Run one separate diagnostic for each timeout without a final provider response."""

import asyncio
import json
import shutil
import sys
from pathlib import Path

from activation.choice.study import SERVER
from activation.live.study import collect
from activation.run import snapshot


def missing(root, freeze):
    failed = []
    for case, n, a in freeze["order"]:
        path = root / f"{case}-{n}-{a}"
        if (path / "row.json").exists():
            continue
        events = [
            json.loads(line) for line in (path / "raw.jsonl").read_text().splitlines()
        ]
        assert events and events[0]["subtype"] == "init"
        assert not any(e["type"] == "result" for e in events)
        assert not (path / "runs.jsonl").exists()
        failed.append((case, n, a))
    return failed


async def main(root):
    freeze = json.loads((root / "freeze.json").read_text())
    assert snapshot(root / "plugin") == freeze["files"]
    failed = missing(root, freeze)
    out = root / "diagnostic"
    out.mkdir()
    shutil.copytree(root / "plugin", out / "plugin")
    shutil.copyfile(root / "tables.json", out / "tables.json")
    await asyncio.gather(
        *(
            collect(out, c, n, a, *freeze["briefs"][c][a], server=SERVER)
            for c, n, a in failed
        )
    )


if __name__ == "__main__":
    asyncio.run(main(Path(sys.argv[1]).resolve()))
