"""Collect a separate attempt for sessions that timed out without any final answer."""

import asyncio
import json
import shutil
import sys
import time
from pathlib import Path

from activation.live.study import collect
from activation.run import snapshot
from activation.unaided.study import SERVER, TOOL


async def main(root):
    frozen = json.loads((root / "freeze.json").read_text())
    assert frozen["files"] == snapshot(root / "plugin")
    target = root / "diagnostic"
    if not target.exists():
        target.mkdir()
        shutil.copytree(root / "plugin", target / "plugin")
        shutil.copyfile(root / "source.tar", target / "source.tar")
    sem = asyncio.Semaphore(2)

    async def one(c, n, a):
        async with sem:
            if (target / f"{c}-{n}-{a}").exists():
                return
            r = await collect(
                target,
                c,
                n,
                a,
                *frozen["briefs"][c][a],
                server=SERVER,
                tool=TOOL,
                limit=240,
            )
            print("diagnostic", len(r["runs"]), r["error"], flush=True)

    missing = []
    for c, n, a in frozen["order"]:
        folder = root / f"{c}-{n}-{a}"
        log = folder / "raw.jsonl"
        if (
            (folder / "row.json").exists()
            or (target / folder.name).exists()
            or not log.exists()
        ):
            continue
        # A call can take 240 seconds. Leave a margin for teardown.
        if time.time() - (folder / "stderr").stat().st_mtime < 265:
            continue
        events = [json.loads(x) for x in log.read_text().splitlines()]
        assert not any(e["type"] == "result" for e in events)
        missing.append(one(c, n, a))
    print(len(missing), "missing sessions", flush=True)
    results = await asyncio.gather(*missing, return_exceptions=True)
    if any(results):
        raise RuntimeError([repr(r) for r in results if r])


if __name__ == "__main__":
    asyncio.run(main(Path(sys.argv[1]).resolve()))
