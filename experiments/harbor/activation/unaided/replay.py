"""Replay reviewer commands only in isolated Linux workspaces on each sibling patch."""

import argparse
import json
import lzma
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory

from activation.unaided.box import files, project, run, tree
from activation.unaided.cases import CASES
from activation.unaided.report import ARCHIVE, check


def replay(archive, review, case):
    with project(archive, case) as box:
        results = [run(box, entry["code"]) for entry in review["runs"]]
        return {"id": review["id"], "case": case, "runs": results, "files": files(box)}


def candidates(data):
    for diagnostic in (False, True):
        for row in check(data, diagnostic=diagnostic):
            key = str(row["id"])
            if diagnostic:
                if key not in data.get("diagnostic", {}):
                    continue
                key = "d" + key
            if (
                row["ran"]
                or row["kept"]
                or any("bun " in entry["code"] for entry in row["runs"])
            ):
                yield key, row


def both(data, root):
    archive = tree(root)
    jobs = [
        (key, r, c)
        for key, r in candidates(data)
        for c, (family, _) in CASES.items()
        if family == r["family"]
    ]
    pairs = {}
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = pool.map(lambda item: replay(archive, *item[1:]), jobs)
        for (key, row, case), result in zip(jobs, results, strict=True):
            pairs.setdefault(key, []).append(result)
            marks = data["extra_marks" if key.startswith("d") else "marks"]
            print(key, case, list(result["files"]))
            for j in marks[str(row["id"])]["commands"]:
                entry = result["runs"][j]
                print(j, entry["status"], entry["output"][-500:])
    return pairs


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    data = json.loads(lzma.decompress(ARCHIVE.read_bytes()))
    with TemporaryDirectory() as tmp:
        results = both(data, Path(tmp))
        with args.output.open("xb") as f:
            f.write(lzma.compress(json.dumps(results).encode()))
