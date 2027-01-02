"""Run a blinded comparison and replay the published suites without a model."""

import argparse
import gzip
import json
import random
import shutil
from collections import Counter
from pathlib import Path
from typing import ClassVar

from formal_bench.prepare import IMAGE, sha
from reconcile_bench.agent import Author
from reconcile_bench.report import collect

from scope_transfer import fixture
from scope_transfer.grade import grade

HERE = Path(__file__).resolve().parent
GUIDES = {
    "baseline": gzip.decompress(
        (HERE.parent / "reconcile_bench/scope/standalone/guide.txt.gz").read_bytes()
    ).decode(),
    "candidate": "--- SKILL.md ---\n" + (HERE / "candidate.md").read_text(),
}
ARCHIVE = HERE / "evidence.json.gz"


class ContractAuthor(Author):
    use_snapshot = False
    schema: ClassVar[dict] = {
        "type": "object",
        "properties": {
            "tests": {
                "type": "array",
                "items": {"type": "string"},
                "minItems": 1,
                "maxItems": 4,
            }
        },
        "required": ["tests"],
        "additionalProperties": False,
    }


def prompt(case, arm, contract, guides):
    return (
        contract.BRIEFS[case]
        + """

Apply this engineering guide within the task constraints.
"""
        + guides[arm]
    )


def prepare(job, contract, guides, revision):
    rng = random.Random(74018)
    trials = {}
    for case in contract.BRIEFS:
        controls = list(contract.WITNESSES[case].values())
        calibration = grade(case, controls, contract=contract)
        assert set(calibration["clean"]) == {"pass"}
        for i, result in enumerate(calibration["faults"].values()):
            assert result["caught"] == [i]
        for repeat in range(3):
            for arm in rng.sample(list(guides), len(guides)):
                key = f"st-{rng.getrandbits(48):012x}"
                task = job / "tasks" / key
                tests = task / "tests"
                tests.mkdir(parents=True)
                (task / "environment").mkdir()
                (task / "solution").mkdir()
                text = prompt(case, arm, contract, guides)
                (task / "instruction.md").write_text(text)
                (task / "task.toml").write_text(f'''version = "1.0"
[environment]
docker_image = "{IMAGE}"
network_mode = "no-network"
[agent]
timeout_sec = 185
[verifier]
timeout_sec = 65
''')
                shutil.copy(contract.__file__, tests / "fixture.py")
                shutil.copy(HERE / "grade.py", tests)
                (tests / "case.txt").write_text(case)
                (tests / "test.sh").write_text(
                    "#!/bin/sh\nset -eu\npython3 -B /tests/grade.py\n"
                )
                (task / "solution/solve.sh").write_text(
                    "#!/bin/sh\ncat > /app/answer.json <<'JSON'\n"
                    + json.dumps({"tests": controls})
                    + "\nJSON\n"
                )
                if repeat == 0 and arm == next(iter(guides)):
                    shutil.copytree(task, job / "controls" / key)
                trials[key] = {
                    "case": case,
                    "arm": arm,
                    "repeat": repeat,
                    "prompt": sha(text),
                }
    (job / "manifest.json").write_text(
        json.dumps({"revision": revision, "trials": trials}, indent=2)
    )


def check(rows, contract, guides):
    expected = {(c, a, r) for c in contract.BRIEFS for a in guides for r in range(3)}
    for row in rows:
        case, arm = row["case"], row["arm"]
        expected.remove((case, arm, row["repeat"]))
        assert row["prompt"] == sha(prompt(case, arm, contract, guides))
        assert not row["reads"]
        assert grade(case, row["answer"]["tests"], contract=contract) == row["evidence"]
    assert not expected
    for arm in guides:
        group = [r for r in rows if r["arm"] == arm]
        print(
            arm, "sessions", len(group), "USD", round(sum(r["cost"] for r in group), 4)
        )
        for case in contract.BRIEFS:
            trials = [r for r in group if r["case"] == case]
            counts = {
                k: sum(bool(r["evidence"]["faults"][k]["caught"]) for r in trials)
                for k in contract.WITNESSES[case]
            }
            clean = Counter(s for r in trials for s in r["evidence"]["clean"])
            print(
                case,
                counts,
                dict(clean),
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--prepare", type=Path)
    action.add_argument("--collect", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument(
        "--study", choices=("original", "museum", "blind"), default="original"
    )
    args = parser.parse_args()
    contract, guides = fixture, GUIDES
    if args.study != "original":
        folder = HERE / "validity"
        guides = {
            "validity": "--- SKILL.md ---\n" + (folder / "candidate.md").read_text()
        }
        if args.study == "blind":
            from scope_transfer.validity import fixture as contract

            guides = {"baseline": GUIDES["baseline"], **guides}
        args.out = args.out or folder / (args.study + ".json.gz")
    args.out = args.out or ARCHIVE
    revision = sha(Path(contract.__file__).read_text())
    if args.prepare:
        prepare(args.prepare, contract, guides, revision)
    elif args.collect:
        rows = collect(args.collect, contract.WITNESSES, revision=revision)
        check(rows, contract, guides)
        with args.out.open("xb") as archive:
            archive.write(
                gzip.compress(
                    json.dumps({"revision": revision, "trials": rows}).encode(), mtime=0
                )
            )
    else:
        evidence = json.loads(gzip.decompress(args.out.read_bytes()))
        assert evidence["revision"] == revision
        check(evidence["trials"], contract, guides)
