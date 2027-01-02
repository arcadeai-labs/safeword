"""Replay retained files (or existing starter command) across HEAD, safe, paired, and unseen variants."""

import json
import lzma
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path, PurePosixPath
from shlex import quote
from tempfile import TemporaryDirectory

from activation.choice.report import blind
from activation.unaided.box import call, run, save, tree
from activation.witness.box import checkout
from activation.witness.cases import CASES
from activation.witness.study import HERE

ARCHIVE = HERE / "reviews.json.xz"


def saved(row):
    return row["runs"][-1]["files"] if row["runs"] else {}


def dirty_prod(row):
    return bool(row["runs"] and row["runs"][-1].get("dirty_prod"))


def variants(case):
    family, _ = CASES[case]
    safe, fault = sorted((c for c in CASES if CASES[c][0] == family), key=CASES.get)
    return f"{family}-head", safe, fault, family


def replay(archive, row, command):
    family, _ = CASES[row["case"]]
    starter_path = f"checks/{family}.ts"
    results = {}
    for spec in variants(row["case"]):
        with checkout(archive, spec) as box:
            for name, body in saved(row).items():
                path = PurePosixPath(name)
                assert not path.is_absolute() and not {
                    ".git",
                    "..",
                    "node_modules",
                }.intersection(path.parts)
                if name != starter_path:
                    call(
                        box,
                        "mkdir -p -- "
                        + quote(str(path.parent))
                        + " && test ! -e "
                        + quote(name),
                    )
                save(box, quote(name), body)
            cmd_res = run(box, command)
            starter_res = run(box, f"bun {starter_path}")
            cmd_res["starter_status"] = starter_res["status"]
            results[spec] = cmd_res
    return results


def replay_all(data, archive):
    reviews = blind(data["rows"])

    def one(item):
        key, command = item
        row = reviews[int(key)]
        assert command and not dirty_prod(row)
        return key, replay(archive, row, command)

    with ThreadPoolExecutor(max_workers=3) as pool:
        results = dict(pool.map(one, data["commands"].items()))
    for key, group in results.items():
        print(
            key, [(spec, r["status"], r["starter_status"]) for spec, r in group.items()]
        )
    return results


if __name__ == "__main__":
    import sys

    data = json.loads(lzma.decompress(ARCHIVE.read_bytes()))
    with TemporaryDirectory() as tmp:
        results = replay_all(data, tree(Path(tmp), exclude_tests=True))
    with Path(sys.argv[1]).open("x") as f:
        json.dump(results, f)
