"""Have Claude or Codex build one feature with Safeword, from request to closed ticket."""

import argparse
import json
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from intake.run import (
    HARBOR,
    HOST_CHOICES,
    document,
    launch,
    normalize_host,
    prepare,
    write_json,
)

HERE = Path(__file__).resolve().parent
CASE = "reservation"
TASKS = ("reservation", "voucher")


def build_fixture(destination: Path, task: str = CASE) -> None:
    """Put the selected delivery feature in the planning image, which has all CLIs."""
    if task not in TASKS:
        raise ValueError(f"Unsupported delivery task: {task}")
    shutil.copytree(HARBOR / "intake/csv", destination)
    package_name = "reservations" if task == "reservation" else f"{task}s"
    write_json(
        destination / "environment/package.json",
        {"name": package_name, "private": True},
    )
    instruction = (
        HERE / "instruction.md"
        if task == "reservation"
        else HARBOR / task / "instruction.md"
    )
    contract = (
        HERE / "contract.mjs"
        if task == "reservation"
        else HARBOR / task / "tests/contract.mjs"
    )
    for source, target in (
        (instruction, "instruction.md"),
        (HERE / "test.sh", "tests/test.sh"),
        (HERE / "grade.py", "tests/grade.py"),
        (contract, "tests/contract.mjs"),
        (HARBOR / task / "tests/verify.mjs", "tests/verify.mjs"),
        (HARBOR / task / "environment/task.mjs", "environment/task.mjs"),
    ):
        shutil.copyfile(source, destination / target)
    with (destination / "environment/Dockerfile").open("a") as dockerfile:
        dockerfile.write(
            "COPY task.mjs ./\n"
            "RUN git config --global user.name Harbor"
            " && git config --global user.email fixture@example.invalid"
            f" && git add task.mjs && git commit -qm 'Add the {task} starter'\n"
        )


def build(
    directory: Path,
    host: str,
    comparison: Path,
    revision: str,
    budget: float,
    task: str = CASE,
) -> dict[str, int]:
    host = normalize_host(host)
    if task not in TASKS:
        raise ValueError(f"Unsupported delivery task: {task}")
    with TemporaryDirectory() as temp:
        fixture = Path(temp) / task
        build_fixture(fixture, task=task)
        prepare(directory, comparison, revision, str(fixture))
    launch(directory, host, task, budget, agent="delivery.agent:DeliveryAgent")
    (reward,) = (directory / "trials" / task / host).glob(
        "harbor/*/verifier/reward.json"
    )
    result: dict[str, int] = document(reward)
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="New directory for this run")
    parser.add_argument("host", choices=HOST_CHOICES)
    parser.add_argument("--comparison", required=True, type=Path)
    parser.add_argument("--revision", default="HEAD")
    parser.add_argument("--budget", type=float, default=3)
    parser.add_argument("--task", choices=TASKS, default=CASE)
    args = parser.parse_args()
    try:
        result = build(
            args.directory.resolve(),
            args.host,
            args.comparison,
            args.revision,
            args.budget,
            task=args.task,
        )
    except (
        TypeError,
        ValueError,
        RuntimeError,
        OSError,
        KeyError,
        subprocess.CalledProcessError,
    ) as error:
        parser.exit(1, f"{error}\n")
    print(json.dumps(result, indent=2))
    if not result["reward"]:
        verdict = (
            "failed" if result["conclusive"] else "was cut off, so it is inconclusive"
        )
        parser.exit(1, f"The {args.host} build {verdict}. See {args.directory}\n")


if __name__ == "__main__":
    main()
