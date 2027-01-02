"""Replay retained check files (or existing starter command) across safe, paired, and unseen variants."""

import json
import lzma
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path, PurePosixPath
from shlex import quote

from activation.choice.report import blind
from activation.post_code_oracle.box import checkout
from activation.post_code_oracle.cases import CASES, variants
from activation.post_code_oracle.study import HERE
from activation.unaided.box import call, run, save

ARCHIVE = HERE / "reviews.json.xz"


def saved(row: dict) -> dict[str, str]:
    return row["runs"][-1]["files"] if row["runs"] else {}


def dirty_prod(row: dict) -> bool:
    return bool(row["runs"] and row["runs"][-1].get("dirty_prod"))


def replay(row: dict, command: str) -> dict:
    family, _ = CASES[row["case"]]
    starter_path = f"checks/{family}.ts"
    results = {}
    for spec in variants(row["case"]):
        with checkout(spec) as box:
            for name, body in saved(row).items():
                path = PurePosixPath(name)
                assert not path.is_absolute() and not {
                    ".git",
                    "..",
                    "node_modules",
                    "src",
                    "specs",
                }.intersection(path.parts), f"Disallowed saved file path: {name}"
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


def replay_all(data: dict) -> dict:
    reviews = blind(data["rows"])

    def one(item: tuple[str, str]):
        key, command = item
        row = reviews[int(key)]
        assert command and not dirty_prod(row)
        return key, replay(row, command)

    with ThreadPoolExecutor(max_workers=3) as pool:
        results = dict(pool.map(one, data["commands"].items()))
    for key, group in results.items():
        print(
            key,
            [(spec, r["status"], r["starter_status"]) for spec, r in group.items()],
        )
    return results


if __name__ == "__main__":
    import sys

    data = json.loads(lzma.decompress(ARCHIVE.read_bytes()))
    results = replay_all(data)
    with Path(sys.argv[1]).open("x") as f:
        json.dump(results, f)
