"""Watch one author decide whether a planned feature needs a spike."""

import argparse
import json
import os
import shutil
import subprocess
import tarfile
from pathlib import Path
from tempfile import TemporaryDirectory

from intake.run import HARBOR, document, launch, prepare, write_json

HERE = Path(__file__).resolve().parent
CASES = ("scans", "labels")
SETUP = {
    "scans": "COPY docs ./docs\n",
    "labels": (
        "COPY data ./data\n"
        "COPY vendor ./vendor\n"
        "COPY labelkit.c /tmp/labelkit.c\n"
        "RUN gcc -O2 -s -o vendor/labelkit/labelkit /tmp/labelkit.c && rm /tmp/labelkit.c\n"
    ),
}


def build_fixture(destination: Path, case: str) -> None:
    """Put a depot project in the planning image."""
    shutil.copytree(HARBOR / "intake/csv", destination)
    environment = destination / "environment"
    write_json(
        environment / "package.json",
        {"name": "depot", "private": True, "type": "module"},
    )
    for source, target in (
        ("instruction.md", "instruction.md"),
        ("test.sh", "tests/test.sh"),
        ("grade.py", "tests/grade.py"),
    ):
        shutil.copyfile(HERE / source, destination / target)
    shutil.copytree(
        HERE / "cases" / case / "environment", environment, dirs_exist_ok=True
    )
    with (environment / "Dockerfile").open("a") as dockerfile:
        dockerfile.write(
            SETUP[case] + "RUN git config --global user.name Harbor"
            " && git config --global user.email fixture@example.invalid"
            " && git add -A && git commit -qm 'Describe the depot'\n"
        )


def ledger(feature: str) -> str:
    """List every scenario with its unchecked test steps, as Safeword's ledger does."""
    lines = ["# Test Definitions", ""]
    for line in map(str.strip, feature.splitlines()):
        if line.startswith("Rule:"):
            lines += [f"## {line}", ""]
        elif line.startswith("Scenario:"):
            lines += [
                f"### {line}",
                "",
                "- [ ] RED",
                "- [ ] GREEN",
                "- [ ] REFACTOR",
                "",
            ]
    return "\n".join(lines)


def seed(root: Path, case: str) -> None:
    """Write the ticket as it stands once its scenarios are approved."""
    source = HERE / "cases" / case
    ticket = document(source / "case.json")
    folder = root / ".project/tickets" / f"{ticket['id']}-{ticket['slug']}"
    folder.mkdir(parents=True)
    for name in ("spec.md", "dimensions.md"):
        shutil.copyfile(source / name, folder / name)
    feature = root / "features" / f"{ticket['slug']}.feature"
    feature.parent.mkdir()
    shutil.copyfile(source / "scenarios.feature", feature)
    (folder / "test-definitions.md").write_text(ledger(feature.read_text()))
    lists = "".join(
        f"{key}:\n" + "".join(f"  - {json.dumps(item)}\n" for item in ticket[key])
        for key in ("scope", "out_of_scope", "done_when")
    )
    (folder / "ticket.md").write_text(
        f"---\nid: {ticket['id']}\nslug: {ticket['slug']}\ntype: feature\n"
        f"phase: scenario-gate\nstatus: in_progress\n{lists}"
        "product_plan_contract: v1\ncreated: 2026-12-28T09:00:00.000Z\n"
        "last_modified: 2026-12-28T11:00:00.000Z\n---\n\n"
        f"# {ticket['title']}\n\n**Goal:** {ticket['goal']}\n\n"
        "**See:** [spec.md](./spec.md)\n\n## Work Log\n\n"
        "- 2026-12-28T09:00:00.000Z Started: Created the ticket\n"
        "- 2026-12-28T09:40:00.000Z Phase: intake → define-behavior\n"
        "- 2026-12-28T10:20:00.000Z Phase: define-behavior → scenario-gate\n"
        "- 2026-12-28T11:00:00.000Z Scenario review: approved with no findings\n"
    )
    (root / ".project/personas.md").write_text(
        "# Personas\n\n## Depot Staff (DS)\n\n**Role:** Loads vans and runs the depot's commands.\n"
    )
    (root / ".project/surfaces.md").write_text(
        "# Surfaces\n\n## Depot commands\n\n**Kind:** CLI\n"
    )


def run(
    directory: Path,
    host: str,
    case: str,
    comparison: Path,
    revision: str,
    budget: float,
) -> dict[str, int]:
    name = f"spike-{case}"
    with TemporaryDirectory() as temp:
        fixture = Path(temp) / name
        build_fixture(fixture, case)
        prepare(directory, comparison, revision, str(fixture))
        seed(Path(temp) / "seed", case)
        with tarfile.open(directory / "seed.tar", "w") as archive:
            # Name each entry, so unpacking leaves the project folder itself alone.
            for entry in sorted((Path(temp) / "seed").iterdir()):
                archive.add(entry, arcname=entry.name)
        # The author never asks this fixture's questions of an operator, so the key only
        # has to name the case.
        key = directory / "answer-key.json"
        write_json(key, {name: {"unused": "unused"}})
        os.environ["SAFEWORD_EVAL_ANSWER_KEY"] = str(key)
    launch(directory, host, name, budget, agent="spike.agent:SpikeAgent")
    (reward,) = (directory / "trials" / name / host).glob(
        "harbor/*/verifier/reward.json"
    )
    result: dict[str, int] = document(reward)
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="New directory for this run")
    parser.add_argument("host", choices=("claude", "codex"))
    parser.add_argument("case", choices=CASES)
    parser.add_argument("--comparison", required=True, type=Path)
    parser.add_argument("--revision", default="HEAD")
    parser.add_argument("--budget", type=float, default=2.5)
    args = parser.parse_args()
    try:
        result = run(
            args.directory.resolve(),
            args.host,
            args.case,
            args.comparison,
            args.revision,
            args.budget,
        )
    except (ValueError, RuntimeError, OSError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"{error}\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
