"""Post-hoc controls. These never change the frozen scores."""

import gzip
import json
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from reconcile_bench.build import DEV, HERE, ROOT, build
from reconcile_bench.cases import FAULTS, SOURCE
from reconcile_bench.grade import grade


def full_schema(job):
    repo = job / "checkout"
    base = repo / "packages/cli"
    archive = subprocess.check_output(
        ["git", "archive", SOURCE, "packages/cli/templates"], cwd=ROOT
    )
    subprocess.run(["tar", "-xf", "-", "-C", repo], input=archive, check=True)
    shutil.copy(HERE / "preservation.ts.in", base / "preservation.ts")
    subprocess.run([DEV, "bun", "preservation.ts"], cwd=base, check=True)


def controls(base):
    probes = [
        "upgrade; expect P template",
        "upgrade; expect P absent",
        "upgrade; expect UNKNOWN absent",
        "expect P absent; upgrade; expect P template",
        "upgrade",
        "stop; upgrade; expect B current",
    ]
    observations = grade(base, ["creation", "missing"], probes)
    assert [x["status"] for x in observations["clean"]] == [
        "pass",
        "fail",
        "invalid",
        "invalid",
        "invalid",
        "pass",
    ]
    assert observations["faults"]["creation"]["caught"] == [0]
    assert observations["faults"]["missing"]["caught"] == [5]
    # A pending namespace scaffold can precede the removal under test.
    checks = [
        "put A old; put B old; disable; stop; created P; unchanged A; expect B old",
        "upgrade; disable; stop; removed A; expect B current; upgrade; expect B absent",
        "root; put G template; full; expect G template",
        "stop; put A changed; upgrade; expect A changed; expect B current",
    ]
    evidence = grade(base, ["root", "intervening"], checks)
    assert all(row["status"] == "pass" for row in evidence["clean"])
    assert evidence["faults"]["root"]["caught"] == [2]
    assert evidence["faults"]["intervening"]["caught"] == [3]
    print(
        "Detection, false alarm, invalid test, ownership and partial retry controls passed"
    )


def preconditions(base, data):
    # An empty project necessarily satisfies a leading absence check.
    # Only remove that exact tautology, and only in the supplemental analysis.
    for row in data:
        tests = row["answer"]["tests"]
        revised = []
        for test in tests:
            steps = [s.strip() for s in test.split(";")]
            if steps[0] == "expect P absent":
                steps = steps[1:]
            revised.append("; ".join(steps))
        if revised == tests:
            continue
        result = grade(base, FAULTS[row["case"]], revised)
        print(
            row["id"],
            row["arm"],
            row["case"],
            [v["status"] for v in result["clean"]],
            "caught",
            [k for k, v in result["faults"].items() if v["caught"]],
        )


if __name__ == "__main__":
    with TemporaryDirectory() as folder:
        job = Path(folder)
        build(job)
        full_schema(job)
        controls(job / "build")
        evidence = HERE / "evidence.json.gz"
        if evidence.exists():
            preconditions(
                job / "build", json.loads(gzip.decompress(evidence.read_bytes()))
            )
