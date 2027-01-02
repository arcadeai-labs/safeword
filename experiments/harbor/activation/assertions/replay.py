"""Run only the retained files, never the author's setup history, against three edits."""

import json
import lzma
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path, PurePosixPath
from shlex import quote
from tempfile import TemporaryDirectory

from activation.assertions.cases import CASES, checkout
from activation.assertions.study import HERE
from activation.choice.report import blind
from activation.unaided.box import call, run, save, tree

ARCHIVE = HERE / "reviews.json.xz"


def saved(row):
    return row["runs"][-1]["files"] if row["runs"] else {}


def siblings(case):
    family, _ = CASES[case]
    safe, fault = sorted((c for c in CASES if CASES[c][0] == family), key=CASES.get)
    return safe, fault, family


def replay(archive, row, command):
    results = {}
    for case in siblings(row["case"]):
        with checkout(archive, case) as box:
            for name, body in saved(row).items():
                path = PurePosixPath(name)
                assert not path.is_absolute() and not {
                    ".git",
                    "..",
                    "node_modules",
                }.intersection(path.parts)
                call(
                    box,
                    "mkdir -p -- "
                    + quote(str(path.parent))
                    + " && test ! -e "
                    + quote(name),
                )
                save(box, quote(name), body)
            results[case] = run(box, command)
    return results


def replay_all(data, archive):
    reviews = blind(data["rows"])

    def one(item):
        key, command = item
        row = reviews[int(key)]
        assert saved(row) and command
        return key, replay(archive, row, command)

    with ThreadPoolExecutor(max_workers=3) as pool:
        results = dict(pool.map(one, data["commands"].items()))
    for key, group in results.items():
        print(key, [(case, r["status"]) for case, r in group.items()])
    return results


if __name__ == "__main__":
    import sys

    data = json.loads(lzma.decompress(ARCHIVE.read_bytes()))
    with TemporaryDirectory() as tmp:
        results = replay_all(data, tree(Path(tmp), exclude_tests=True))
    with Path(sys.argv[1]).open("x") as f:
        json.dump(results, f)
