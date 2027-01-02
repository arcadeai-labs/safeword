"""Post hoc sensitivity check for the two clean cases. No new model calls."""

import json
import lzma
from concurrent.futures import ThreadPoolExecutor

from activation.live.cases import table
from activation.live.report import ARCHIVE, check
from activation.live.runner import execute

CHANGES = {"meter": ("sssssss", 1), "packing": ("12,16,18", (18, 19))}


def challenge(row):
    key, changed = CHANGES[row["case"]]
    target = table(row["case"])
    target[key] = changed
    for run in row["runs"]:
        if run["ok"] and key in run["seen"]:
            altered = execute(target, run["code"])
            if altered["output"] != run["output"] and key in altered["output"]:
                return altered["output"][:180].strip()
    return None


if __name__ == "__main__":
    rows = check(json.loads(lzma.decompress(ARCHIVE.read_bytes())))
    clean = [r for r in rows if r["result"] == "clean"]
    with ThreadPoolExecutor(max_workers=3) as pool:
        for row, out in zip(clean, pool.map(challenge, clean), strict=True):
            print(row["case"], row["n"], row["arm"], out)

    # Keep the original verdict. This tests the effect of a missing import alone.
    failing = next(
        r for r in rows if (r["case"], r["n"], r["arm"]) == ("parcel", 1, "C")
    )
    run = failing["runs"][-1]
    if not run["ok"] and "name 'itertools' is not defined" in run["output"]:
        fixed = execute(table("parcel"), "import itertools\n" + run["code"])
        print("Parcel after import", len(fixed["seen"]), fixed["output"])
