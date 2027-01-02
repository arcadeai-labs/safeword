"""Post-hoc diagnostic only. Repeat layout with the original policy in focus."""

import asyncio
import json
import sys
from pathlib import Path

from activation.additive.trial import freeze, inputs, originals
from activation.run import collect, copy_plugin

REMINDER = " Choose a case that isolates a rule in the original file placement policy. Ignore unrelated features of the test interface."


async def main(root):
    copy_plugin(root)
    manifest = freeze(root)
    order = [k for k in manifest["order"] if k[0] == "layout"]
    manifest.update(order=order, reminder=REMINDER)
    (root / "freeze.json").write_text(json.dumps(manifest, sort_keys=True))
    base = originals()

    async def one(c, n, arm):
        text, note = inputs(base[c, n], arm)
        return await collect(root, c, n, arm, text + REMINDER, note)

    for i in range(0, len(order), 3):
        await asyncio.gather(*(one(*key) for key in order[i : i + 3]))


if __name__ == "__main__":
    asyncio.run(main(Path(sys.argv[1]).resolve()))
