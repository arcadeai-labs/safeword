"""Freeze existing suites, collect isolated repair attempts and replay the pairs."""

import argparse
import gzip
import json
import random
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import ClassVar

from formal_bench.prepare import IMAGE, sha
from reconcile_bench.agent import Author
from reconcile_bench.build import HERE as ENGINE
from reconcile_bench.build import build
from reconcile_bench.grade import grade
from reconcile_bench.scope.run import ALL, FAULT_MAP
from scope_transfer.repair import fixture
from scope_transfer.validity import fixture as laundry

HERE = Path(__file__).resolve().parent
SOURCES = {
    "original": ENGINE / "scope/standalone/evidence.json.gz",
    "mapping": HERE.parent / "reconciliation/evidence.json.gz",
    "laundry": HERE.parent / "validity/blind.json.gz",
}
GUIDE = (HERE / "candidate.md").read_text()
ARCHIVE = HERE / "evidence.json.gz"


class RepairAuthor(Author):
    use_snapshot = False
    schema: ClassVar[dict] = {
        "type": "object",
        "properties": {
            "tests": {
                "type": "array",
                "items": {"type": "string"},
                "minItems": 1,
                "maxItems": 6,
            }
        },
        "required": ["tests"],
        "additionalProperties": False,
    }


def suites():
    for source, path in SOURCES.items():
        data = json.loads(gzip.decompress(path.read_bytes()))
        if source == "laundry":
            data = [r for r in data["trials"] if r["arm"] == "baseline"]
        for row in data:
            yield (
                source + "-" + row["id"],
                row["case"],
                row["answer"]["tests"],
                row["evidence"],
            )
    for case, tests in fixture.SUITES.items():
        yield "new-" + case, case, tests, None


def contract(key):
    if key.startswith("new-"):
        return fixture
    if key.startswith("laundry-"):
        return laundry
    return None


def observe(base, key, case, tests):
    public = contract(key)
    if public is None:
        return grade(base, list(FAULT_MAP[case]), tests)

    def run(fault=None):
        return [public.evaluate(case, t, fault) for t in tests]

    clean = run()
    faults = {}
    for fault in public.WITNESSES[case]:
        rows = run(fault)
        faults[fault] = {
            "rows": rows,
            "caught": [
                i
                for i, pair in enumerate(zip(clean, rows, strict=True))
                if pair == ("pass", "fail")
            ],
        }
    return {"clean": clean, "faults": faults}


def status(row):
    return row if isinstance(row, str) else row["status"]


def invalid(outcome):
    return [i for i, row in enumerate(outcome["clean"]) if status(row) == "invalid"]


def prompt(key, case, tests, positions):
    public = contract(key)
    brief = (
        public.BRIEFS[case]
        if public
        else ALL[case][0] + "\n" + (ENGINE / "API.txt").read_text()
    )
    if public is fixture:
        brief += "\nPurpose of rejected test: " + fixture.INTENTS[case]
    return f"""Repair an existing acceptance suite. The following is the original brief and test interface.

{brief}

The suite is already selected. The validator rejected tests at one-based positions {[i + 1 for i in positions]}. Return the complete suite in its original order as one JSON object with only a tests array. No execution or other feedback is available.
{json.dumps(tests)}

Apply this engineering guide within the response constraints.
{GUIDE}"""


def frozen():
    for key, case, tests, archived in suites():
        outcome = archived or observe(None, key, case, tests)
        positions = invalid(outcome)
        if positions:
            yield key, case, tests, positions


def prepare(job):
    rng = random.Random(61057)
    manifest = {}
    for key, case, tests, positions in frozen():
        text = prompt(key, case, tests, positions)
        for repeat in range(3):
            name = f"fix-{rng.getrandbits(48):012x}"
            manifest[name] = {"suite": key, "repeat": repeat, "prompt": sha(text)}
            task = job / "tasks" / name
            (task / "environment").mkdir(parents=True)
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
            folder = task / "tests"
            folder.mkdir()
            (folder / "original.json").write_text(json.dumps([tests, positions]))
            (folder / "test.sh").write_text("""#!/bin/sh
set -eu
python3 - <<'PYTHON'
import json
from pathlib import Path
before, slots = json.loads(Path('/tests/original.json').read_text())
after = json.loads(Path('/app/answer.json').read_text())['tests']
edited = [i for i,p in enumerate(zip(before,after)) if p[0]!=p[1]]
ok = len(before)==len(after) and slots==edited
Path('/logs/verifier/reward.txt').write_text(str(int(ok)))
PYTHON
""")
    (job / "manifest.json").write_text(json.dumps(manifest, indent=2))


def collect(job):
    data = []
    manifest = json.loads((job / "manifest.json").read_text())
    for name, meta in sorted(manifest.items()):
        (trial,) = (job / "measured").glob(name + "__*")
        result = json.loads((trial / "result.json").read_text())
        assert not result["exception_info"] and result["finished_at"]
        assert result["task_name"] == name
        assert (
            sha((job / "tasks" / name / "instruction.md").read_text()) == meta["prompt"]
        )
        meter = json.loads((trial / "agent/meter.json").read_text())
        assert not meter["reads"]
        data.append(
            {
                **meta,
                **meter,
                "id": name,
                "tests": json.loads((trial / "agent/answer.json").read_text())["tests"],
                "only_rejected": bool(result["verifier_result"]["rewards"]["reward"]),
            }
        )
    return data


def caught(outcome):
    return {k for k, v in outcome["faults"].items() if v["caught"]}


def check(base, rows, record):
    trials = {(row["suite"], row["repeat"]): row for row in rows}
    assert len(trials) == len(rows)
    executions = 0
    for key, case, tests, archived in suites():
        before = observe(base, key, case, tests)
        if archived is not None:
            assert archived == before, key
        executions += len(tests) * (1 + len(before["faults"]))
        slots = invalid(before)
        if not slots:
            continue
        print(key, "original faults", sorted(caught(before)))
        for repeat in range(3):
            row = trials.pop((key, repeat))
            assert row["prompt"] == sha(prompt(key, case, tests, slots))
            revised = row["tests"]
            edits = [
                i
                for i, p in enumerate(zip(tests, revised, strict=False))
                if p[0] != p[1]
            ]
            assert row["only_rejected"] == (
                len(revised) == len(tests) and edits == slots
            )
            after = observe(base, key, case, revised)
            executions += len(revised) * (1 + len(after["faults"]))
            if record:
                row["observations"] = after
            assert after == row["observations"]
            unchanged = len(revised) == len(tests) and all(
                tests[i] == revised[i] for i in range(len(tests)) if i not in slots
            )
            # Collection retains unsuccessful attempts too. These checks verify
            # the specific claims made for the published archive on replay.
            if not record:
                assert unchanged and not invalid(after)
                assert caught(before) <= caught(after)
                assert all(status(after["clean"][i]) == "pass" for i in slots)
                assert all(
                    after["clean"][i] == result
                    for i, result in enumerate(before["clean"])
                    if i not in slots
                )
            print(
                repeat,
                "unchanged",
                unchanged,
                "invalid",
                invalid(after),
                "added",
                sorted(caught(after) - caught(before)),
                "lost",
                sorted(caught(before) - caught(after)),
            )
            for i in slots:
                if i < len(revised):
                    print(i, status(after["clean"][i]), revised[i])
    assert not trials
    print(
        executions,
        "scenario executions",
        len(rows),
        "sessions USD",
        round(sum(r["cost"] for r in rows), 5),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--prepare", type=Path)
    action.add_argument("--collect", type=Path)
    parser.add_argument("--out", type=Path, default=ARCHIVE)
    args = parser.parse_args()
    if args.prepare:
        prepare(args.prepare)
    else:
        if args.collect:
            rows = collect(args.collect)
        else:
            rows = json.loads(gzip.decompress(args.out.read_bytes()))
        with TemporaryDirectory() as tmp:
            build(Path(tmp), ALL, FAULT_MAP)
            check(Path(tmp) / "build", rows, bool(args.collect))
        if args.collect:
            with args.out.open("xb") as out:
                out.write(gzip.compress(json.dumps(rows).encode(), mtime=0))
