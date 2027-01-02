"""Freeze blinded tasks, their reference answers, and the clean read-only source excerpts."""

import argparse
import gzip
import json
import random
import shutil
import subprocess
from pathlib import Path

from formal_bench.prepare import HERE as PILOT
from formal_bench.prepare import IMAGE, sha

from reconcile_bench.build import HERE, build
from reconcile_bench.cases import BRIEFS, FAULTS, REV

REQUEST = """{brief}

{starter}
Design runnable regression tests that check the user's promise. Choose the least complicated adequate approach. Determine which scenarios matter, using the read-only source excerpts as useful. Do not repeat the starter. Return tests in the fixture language below. Each independent test is a single semicolon-separated string. Choose the method actually used. State what a passing run would establish and one concrete limit in at most 45 words. Use all-histories only if the suite establishes the promise over every possible history. You cannot run the tests here.

{api}"""


def prepare(job, briefs=BRIEFS, faults=FAULTS, *, conditions=None, seed=65513):
    manifest = {
        "revision": REV,
        "image": subprocess.check_output(
            ["docker", "image", "inspect", IMAGE, "--format", "{{.Id}}"], text=True
        ).strip(),
        "trials": {},
    }
    arms = json.loads(gzip.decompress((PILOT / "guides.json.gz").read_bytes()))
    rng = random.Random(seed)
    for file in [
        "plan.md",
        "API.txt",
        "cases.py",
        "fixture.js",
        "agent.py",
        "grade.py",
        "prepare.py",
        "build.py",
    ]:
        (job / "frozen").mkdir(exist_ok=True)
        shutil.copy(HERE / file, job / "frozen")
    for case, (brief, starter) in briefs.items():
        prompt = REQUEST.format(
            brief=brief,
            starter=f"Existing passing smoke check: {starter}."
            if starter
            else "There are no existing checks.",
            api=(HERE / "API.txt").read_text(),
        )
        keys = list(faults[case])
        for repeat in range(3):
            options = arms if conditions is None else conditions[case]
            for arm, guide in options.items():
                key = f"sc-{rng.getrandbits(40):010x}"
                task = job / "tasks" / key
                for folder in ["tests/dist", "environment", "solution"]:
                    (task / folder).mkdir(parents=True)
                tests = task / "tests"
                text = prompt
                if guide:
                    text += (
                        "\n\nApply this engineering guide within the task constraints.\n"
                        + guide
                    )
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
                shutil.copy(HERE / "grade.py", tests)
                shutil.copytree(job / "build/templates", tests / "templates")
                shutil.copy(job / "build/package.json", tests)
                for script in ["clean", *keys]:
                    shutil.copy(job / "build/dist" / (script + ".js"), tests / "dist")
                (tests / "keys.json").write_text(json.dumps(keys))
                (tests / "test.sh").write_text(
                    "#!/bin/sh\nset -eu\npython3 -B /tests/grade.py /tests\n"
                )
                controls = {"tests": [faults[case][k][2] for k in keys]}
                (task / "solution/solve.sh").write_text(
                    "#!/bin/sh\ncat > /app/answer.json <<'JSON'\n"
                    + json.dumps(controls)
                    + "\nJSON\n"
                )
                if not repeat and arm == next(iter(options)):
                    shutil.copytree(task, job / "controls" / key)
                manifest["trials"][key] = {
                    "case": case,
                    "arm": arm,
                    "repeat": repeat,
                    "prompt": sha(text),
                }
    (job / "manifest.json").write_text(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job", type=Path)
    args = parser.parse_args()
    build(args.job)
    prepare(args.job)
