"""Run a Safeword on/off Harbor comparison on one coding host."""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from intake.run import (
    HARBOR,
    HOST_CHOICES,
    ComparisonSnapshot,
    document,
    launch,
    normalize_host,
    pin_fixture_versions,
    prepare,
    write_json,
)

HERE = Path(__file__).resolve().parent
ARMS = ("baseline", "checkout")
CLAUDE_INSTALL = "RUN npm install -g bun@1.4.4 @anthropic-ai/claude-code@2.1.326"
HOST_CLI_ARGS = """ARG CLAUDE_VERSION
ARG CODEX_VERSION
ARG AGY_VERSION
ARG AGY_AMD64_URL
ARG AGY_AMD64_SHA512
ARG AGY_ARM64_URL
ARG AGY_ARM64_SHA512
ARG GROK_VERSION
ARG GROK_AMD64_URL
ARG GROK_AMD64_SHA256
ARG GROK_ARM64_URL
ARG GROK_ARM64_SHA256
"""
KNOWN_TASKS = (
    "edit-preservation",
    "reservation",
    "extractor-trace-empty",
    "extractor-discovery",
    "extractor-thin-text",
    "false-done",
    "simple-fix",
    "behavior-proof",
    "regression-proof",
    "eval-proof",
    "arcade-outlook",
    "www-home",
)


def coding_model(snapshot: ComparisonSnapshot, host: str) -> str:
    canonical = normalize_host(host)
    models = snapshot["models"]
    if canonical == "claude":
        author = models.get("author")
        if isinstance(author, str) and author:
            return author
        return models["claude"]
    return models[canonical]


def host_cli_install() -> str:
    dockerfile = (HARBOR / "intake/csv/environment/Dockerfile").read_text()
    start = dockerfile.index("RUN npm install --global")
    end = dockerfile.index("WORKDIR /app")
    return dockerfile[start:end].rstrip() + "\n"


def inject_host_clis(text: str) -> str:
    already_pinned = "ARG GROK_VERSION" in text and "ARG AGY_VERSION" in text
    if "ARG CLAUDE_VERSION" not in text:
        lines = text.splitlines(keepends=True)
        inserted = False
        rebuilt: list[str] = []
        for line in lines:
            rebuilt.append(line)
            if not inserted and line.startswith("FROM "):
                rebuilt.append(HOST_CLI_ARGS)
                inserted = True
        if not inserted:
            raise ValueError("Comparison task Dockerfile has no FROM stage")
        text = "".join(rebuilt)
    install = host_cli_install()
    if CLAUDE_INSTALL in text:
        return text.replace(CLAUDE_INSTALL, install.rstrip(), 1)
    if "FROM safeword-harbor-proof-base:" in text:
        marker = "WORKDIR /app\n"
        if marker not in text:
            raise ValueError("Proof-base comparison task must set WORKDIR /app")
        return text.replace(marker, marker + install, 1)
    if (
        already_pinned
        and "@anthropic-ai/claude-code@" in text
        and "@openai/codex@" in text
    ):
        return text
    marker = "WORKDIR /app\n"
    if marker in text:
        return text.replace(marker, marker + install, 1)
    raise ValueError("Comparison task Dockerfile has no known CLI install step")


def resolve_task(task: str) -> Path:
    named = HARBOR / task
    if task in KNOWN_TASKS or (named.is_dir() and (named / "task.toml").is_file()):
        source = named
    else:
        source = Path(task)
    if not source.is_dir() or not (source / "task.toml").is_file():
        raise ValueError(f"Unknown eval task: {task}")
    return source.resolve()


def materialize_task(
    snapshot: ComparisonSnapshot, destination: Path, task: str, *, pin: bool = True
) -> None:
    source = resolve_task(task)
    if destination.exists():
        raise FileExistsError(destination)
    shutil.copytree(source, destination)
    dockerfile = destination / "environment/Dockerfile"
    dockerfile.write_text(inject_host_clis(dockerfile.read_text()))
    if pin:
        pin_fixture_versions(snapshot, dockerfile)


def prepare_comparison(
    directory: Path, comparison: Path, revision: str, task: str
) -> None:
    snapshot: ComparisonSnapshot = document(comparison)
    with TemporaryDirectory() as temp:
        staged = Path(temp) / "task"
        materialize_task(snapshot, staged, task, pin=False)
        prepare(directory, comparison, revision, str(staged))
        build = document(directory / "build.json")
        build["fixture"] = task
        write_json(directory / "build.json", build)


def launch_arm(directory: Path, host: str, arm: str, task: str, budget: float) -> None:
    if arm not in ARMS:
        raise ValueError(f"Unknown comparison arm: {arm}")
    host = normalize_host(host)
    os.environ["SAFEWORD_EVAL_ARM"] = arm
    snapshot: ComparisonSnapshot = document(directory / "comparison.json")
    launch(
        directory,
        host,
        f"{Path(task).name}-{arm}",
        budget,
        agent="comparison.agent:ComparisonHostAgent",
        model=coding_model(snapshot, host),
    )


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="New directory for this run")
    parser.add_argument("host", choices=HOST_CHOICES)
    parser.add_argument("--comparison", required=True, type=Path)
    parser.add_argument("--revision", default="HEAD")
    parser.add_argument("--task", default="simple-fix")
    parser.add_argument("--budget", type=float, default=1)
    parser.add_argument("--arm", dest="arms", action="append", choices=ARMS)
    args = parser.parse_args(argv)
    if not args.arms:
        args.arms = list(ARMS)
    return args


def main() -> None:
    args = parse_args()
    try:
        prepare_comparison(
            args.directory.resolve(),
            args.comparison,
            args.revision,
            args.task,
        )
        for arm in args.arms:
            launch_arm(
                args.directory.resolve(),
                args.host,
                arm,
                args.task,
                args.budget,
            )
    except (
        TypeError,
        ValueError,
        RuntimeError,
        OSError,
        KeyError,
        subprocess.CalledProcessError,
    ) as error:
        raise SystemExit(f"{error}\n") from error


if __name__ == "__main__":
    main()
