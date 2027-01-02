"""Prepare a frozen intake comparison and run one blind preference in Harbor."""

import argparse
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import tarfile
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, NotRequired, TypedDict

from .agy_auth import (
    DEFAULT_AGY_AUTH,
    AntigravityArtifact,
    validate_antigravity_artifact,
)
from .decisions import policy as decision_policy
from .grok_auth import DEFAULT_GROK_AUTH, GrokArtifact, validate_grok_artifact

HERE = Path(__file__).resolve().parent
HARBOR = HERE.parent
HOSTS = ("claude", "codex", "antigravity", "grok")
HOST_CHOICES = (*HOSTS, "agy", "grok-build")
HOST_ALIASES = {"agy": "antigravity", "grok-build": "grok"}
DEFAULT_HOSTS = ("claude", "codex")


def normalize_host(host: str) -> str:
    canonical = HOST_ALIASES.get(host, host)
    if canonical not in HOSTS:
        raise ValueError(f"Unsupported Harbor host: {host}")
    return canonical


def expected_reviewer(host: str) -> str:
    canonical = normalize_host(host)
    return "codex" if canonical == "claude" else "claude"


def hosts_for(snapshot: dict[str, object]) -> tuple[str, ...]:
    models = snapshot.get("models", snapshot)
    if not isinstance(models, dict):
        return DEFAULT_HOSTS
    found = tuple(host for host in HOSTS if host in models)
    return found or DEFAULT_HOSTS


PAIRED_TASKS = {
    "intake-cafe-waitlist": "cafe-waitlist",
    "intake-bookmark-duplicate": "bookmark",
    "intake-bookmark-specified": "bookmark-specified",
    "intake-shift-overlap": "shift",
    "intake-shift-specified": "shift-specified",
}
BUILTIN = (
    "csv",
    "parcel",
    "parcel-specified",
    "equipment-loans",
    *PAIRED_TASKS.values(),
)
BUNDLE_PATHS = (
    "plugin",
    "packages/cli/codex-plugin",
    ".claude-plugin/marketplace.json",
    ".agents/plugins/marketplace.json",
)


class ModelPricing(TypedDict):
    models: dict[str, object]


class ComparisonSnapshot(TypedDict):
    models: dict[str, str]
    versions: dict[str, str]
    pricing: ModelPricing
    effort: NotRequired[str]
    antigravity_release: NotRequired[dict[str, AntigravityArtifact]]
    grok_release: NotRequired[dict[str, GrokArtifact]]


def document(path: Path) -> Any:
    """Decode a JSON value. Callers supply the schema for the file they own."""
    return json.loads(path.read_text())


def write_json(path: Path, value: object) -> None:
    path.write_text(json.dumps(value, indent=2) + "\n")


def pin_dockerfile_arg(text: str, arg_name: str, value: str) -> str:
    pattern = re.compile(rf"^[ \t]*ARG[ \t]+{re.escape(arg_name)}[ \t]*$", re.MULTILINE)
    updated, count = pattern.subn(f"ARG {arg_name}={value}", text, count=1)
    if count != 1:
        raise ValueError(f"Task Dockerfile must declare ARG {arg_name}")
    return updated


def materialize_fixture(
    snapshot: ComparisonSnapshot, destination: Path, task: str
) -> None:
    if task in BUILTIN:
        shutil.copytree(HERE / "csv", destination)
        if task != "csv":
            prompt_name = (
                task.removesuffix("-specified")
                if task in PAIRED_TASKS.values()
                else task
            )
            shutil.copyfile(
                HERE / "prompts" / f"{prompt_name}.md",
                destination / "instruction.md",
            )
            if task in PAIRED_TASKS.values() and task.endswith("-specified"):
                spec = decision_policy(f"intake-{task}")
                if spec is None:
                    raise ValueError(
                        f"Missing decision policy for the supplied {task} fixture"
                    )
                with (destination / "instruction.md").open("a") as prompt:
                    prompt.write("\n" + spec["options"][spec["expected"]] + "\n")
            write_json(
                destination / "environment/package.json",
                {
                    "name": {
                        "bookmark": "bookmarks",
                        "shift": "shift-scheduler",
                        "cafe-waitlist": "cafe-waitlist",
                        "equipment-loans": "equipment-loans",
                    }.get(prompt_name, "parcel-shelf"),
                    "private": True,
                },
            )
    else:
        source = Path(task).resolve(strict=True)
        if not all(
            (source / path).is_file()
            for path in (
                "task.toml",
                "instruction.md",
                "environment/Dockerfile",
                "tests/test.sh",
            )
        ):
            raise ValueError(
                "A custom intake task must have a Harbor fixture, Dockerfile and verifier"
            )
        shutil.copytree(source, destination)
    pin_fixture_versions(snapshot, destination / "environment/Dockerfile")


def pin_fixture_versions(snapshot: ComparisonSnapshot, dockerfile: Path) -> None:
    text = dockerfile.read_text()
    required_hosts = ["claude", "codex"]
    if "antigravity" in snapshot["versions"] or "antigravity" in snapshot["models"]:
        required_hosts.append("antigravity")
    if "grok" in snapshot["versions"] or "grok" in snapshot["models"]:
        required_hosts.append("grok")
    arg_names = {
        "claude": "CLAUDE_VERSION",
        "codex": "CODEX_VERSION",
        "antigravity": "AGY_VERSION",
        "grok": "GROK_VERSION",
    }
    for host in required_hosts:
        version = snapshot["versions"][host]
        if not re.fullmatch(r"\d+\.\d+\.\d+", version):
            raise ValueError(f"Invalid {host} CLI version")
        if snapshot["models"][host] not in snapshot["pricing"]["models"]:
            raise ValueError(f"No frozen price for {host}")
        text = pin_dockerfile_arg(text, arg_names[host], version)
    if "antigravity" in required_hosts:
        release = snapshot.get("antigravity_release")
        if not isinstance(release, dict):
            raise ValueError(
                "Comparison snapshot with antigravity must include pinned antigravity_release Linux artifacts"
            )
        amd64 = validate_antigravity_artifact("linux_amd64", release.get("linux_amd64"))
        arm64 = validate_antigravity_artifact("linux_arm64", release.get("linux_arm64"))
        for arg_name, value in (
            ("AGY_AMD64_URL", amd64["url"]),
            ("AGY_AMD64_SHA512", amd64["sha512"]),
            ("AGY_ARM64_URL", arm64["url"]),
            ("AGY_ARM64_SHA512", arm64["sha512"]),
        ):
            text = pin_dockerfile_arg(text, arg_name, value)
    if "grok" in required_hosts:
        release = snapshot.get("grok_release")
        if not isinstance(release, dict):
            raise ValueError(
                "Comparison snapshot with grok must include pinned grok_release Linux artifacts"
            )
        amd64 = validate_grok_artifact("linux_amd64", release.get("linux_amd64"))
        arm64 = validate_grok_artifact("linux_arm64", release.get("linux_arm64"))
        for arg_name, value in (
            ("GROK_AMD64_URL", amd64["url"]),
            ("GROK_AMD64_SHA256", amd64["sha256"]),
            ("GROK_ARM64_URL", arm64["url"]),
            ("GROK_ARM64_SHA256", arm64["sha256"]),
        ):
            text = pin_dockerfile_arg(text, arg_name, value)
    dockerfile.write_text(text)


def resolve_revision(revision: str) -> str:
    return subprocess.check_output(
        ["git", "rev-parse", "--verify", "--end-of-options", f"{revision}^{{commit}}"],
        cwd=HARBOR,
        text=True,
    ).strip()


def package_antigravity_plugin(repo: Path, sha: str, bundle: Path) -> None:
    """Build and append the Antigravity profile plugin for revision sha into bundle.tar."""
    with TemporaryDirectory(prefix="harbor-agy-plugin-") as temp:
        root = Path(temp)
        checkout = root / "checkout"
        checkout.mkdir()
        with subprocess.Popen(
            ["git", "archive", sha, "package.json", "packages/cli"],
            cwd=repo,
            stdout=subprocess.PIPE,
        ) as archive:
            assert archive.stdout is not None
            with tarfile.open(fileobj=archive.stdout, mode="r|*") as stream:
                stream.extractall(checkout, filter="data")
            if archive.wait() != 0:
                raise RuntimeError(f"Could not archive packages/cli from {sha}")
        for rel in ("node_modules", "packages/cli/node_modules"):
            source = repo / rel
            target = checkout / rel
            if source.exists() and not target.exists():
                target.symlink_to(source)
        cli_dir = checkout / "packages/cli"
        dev = str(repo / "scripts/dev")
        subprocess.run(
            [dev, "bun", "scripts/build-antigravity-runtime.ts"],
            cwd=cli_dir,
            check=True,
        )
        rendered = root / "antigravity-plugin"
        rendered.mkdir()
        render_code = (
            "import { copyFileSync, mkdirSync } from 'node:fs';"
            "import path from 'node:path';"
            "import { renderAntigravityAssets } from './src/antigravity/profile.ts';"
            "const out = process.argv[1];"
            "renderAntigravityAssets(out);"
            "mkdirSync(path.join(out, 'runtime'), { recursive: true });"
            "copyFileSync('dist/runtime/cli.js', path.join(out, 'runtime/cli.js'));"
        )
        subprocess.run(
            [dev, "bun", "-e", render_code, str(rendered)],
            cwd=cli_dir,
            check=True,
        )
        with tarfile.open(bundle, "a") as tar:
            for item in sorted(rendered.rglob("*")):
                rel_path = item.relative_to(rendered).as_posix()
                info = tar.gettarinfo(
                    str(item), arcname=f"antigravity-plugin/{rel_path}"
                )
                info.uid = 0
                info.gid = 0
                info.uname = ""
                info.gname = ""
                info.mtime = 0
                if item.is_file():
                    with item.open("rb") as data:
                        tar.addfile(info, data)
                else:
                    tar.addfile(info)


def package_candidate_plugins(repo: Path, sha: str, bundle: Path) -> None:
    """Build candidate Claude and Codex plugins from packages/cli at sha into bundle.tar."""
    with TemporaryDirectory(prefix="harbor-candidate-plugins-") as temp:
        root = Path(temp)
        checkout = root / "checkout"
        checkout.mkdir()
        with subprocess.Popen(
            [
                "git",
                "archive",
                sha,
                "package.json",
                ".prettierrc",
                ".claude-plugin/marketplace.json",
                ".agents/plugins/marketplace.json",
                "plugin/README.md",
                "packages/cli",
            ],
            cwd=repo,
            stdout=subprocess.PIPE,
        ) as archive:
            assert archive.stdout is not None
            with tarfile.open(fileobj=archive.stdout, mode="r|*") as stream:
                stream.extractall(checkout, filter="data")
            if archive.wait() != 0:
                raise RuntimeError(f"Could not archive candidate source from {sha}")
        for rel in ("node_modules", "packages/cli/node_modules"):
            source = repo / rel
            target = checkout / rel
            if source.exists() and not target.exists():
                target.symlink_to(source)
        cli_dir = checkout / "packages/cli"
        dev = str(repo / "scripts/dev")
        claude_out = root / "claude-plugin"
        codex_out = root / "codex-plugin"
        claude_out.mkdir()
        shutil.copyfile(checkout / "plugin/README.md", claude_out / "README.md")
        subprocess.run(
            [dev, "bun", "scripts/generate-claude-plugin.ts", "--candidate"],
            cwd=cli_dir,
            env={
                **os.environ,
                "SAFEWORD_CLAUDE_GENERATED_PLUGIN_ROOT": str(claude_out),
            },
            check=True,
        )
        subprocess.run(
            [
                dev,
                "bun",
                "scripts/generate-codex-plugin.ts",
                "--candidate",
                str(codex_out),
            ],
            cwd=cli_dir,
            check=True,
        )
        with tarfile.open(bundle, "w") as tar:
            for rel_manifest in (
                ".claude-plugin/marketplace.json",
                ".agents/plugins/marketplace.json",
            ):
                src = checkout / rel_manifest
                info = tar.gettarinfo(str(src), arcname=rel_manifest)
                info.uid = info.gid = 0
                info.uname = info.gname = ""
                info.mtime = 0
                with src.open("rb") as data:
                    tar.addfile(info, data)
            for src_root, prefix in (
                (claude_out, "plugin"),
                (codex_out, "packages/cli/codex-plugin"),
            ):
                for item in sorted(src_root.rglob("*")):
                    rel_path = item.relative_to(src_root).as_posix()
                    info = tar.gettarinfo(str(item), arcname=f"{prefix}/{rel_path}")
                    info.uid = info.gid = 0
                    info.uname = info.gname = ""
                    info.mtime = 0
                    if item.is_file():
                        with item.open("rb") as data:
                            tar.addfile(info, data)
                    else:
                        tar.addfile(info)


def package_grok_plugin(repo: Path, sha: str, bundle: Path) -> None:
    """Build and append the Grok Build profile plugins for revision sha into bundle.tar."""
    with TemporaryDirectory(prefix="harbor-grok-plugin-") as temp:
        root = Path(temp)
        checkout = root / "checkout"
        checkout.mkdir()
        with subprocess.Popen(
            ["git", "archive", sha, "package.json", "packages/cli"],
            cwd=repo,
            stdout=subprocess.PIPE,
        ) as archive:
            assert archive.stdout is not None
            with tarfile.open(fileobj=archive.stdout, mode="r|*") as stream:
                stream.extractall(checkout, filter="data")
            if archive.wait() != 0:
                raise RuntimeError(f"Could not archive packages/cli from {sha}")
        for rel in ("node_modules", "packages/cli/node_modules"):
            source = repo / rel
            target = checkout / rel
            if source.exists() and not target.exists():
                target.symlink_to(source)
        cli_dir = checkout / "packages/cli"
        dev = str(repo / "scripts/dev")
        subprocess.run(
            [dev, "bun", "scripts/build-antigravity-runtime.ts"],
            cwd=cli_dir,
            check=True,
        )
        generator = "scripts/generate-grok-plugin.ts"
        if not (cli_dir / generator).exists():
            # Revisions before the rename ship the generator under its Cursor name.
            generator = "scripts/generate-cursor-plugin.ts"
        subprocess.run(
            [
                dev,
                "bun",
                generator,
                "--grok-cli",
                "--output",
                "dist/grok-extension",
                "--core-output",
                "dist/grok-core",
            ],
            cwd=cli_dir,
            check=True,
        )
        rendered = root / "grok-plugin"
        rendered.mkdir()
        shutil.copyfile(cli_dir / "package.json", rendered / "package.json")
        shutil.copytree(cli_dir / "templates", rendered / "templates")
        shutil.copytree(cli_dir / "dist/grok-core", rendered / "dist/grok-core")
        shutil.copytree(
            cli_dir / "dist/grok-extension", rendered / "dist/grok-extension"
        )
        grok_runtime = "scripts/build-grok-runtime.ts"
        if (cli_dir / grok_runtime).exists():
            # Newer installers assemble the plugins from this shared runtime.
            subprocess.run([dev, "bun", grok_runtime], cwd=cli_dir, check=True)
            shutil.copytree(
                cli_dir / "dist/grok-runtime", rendered / "dist/grok-runtime"
            )
        runtime = rendered / "runtime"
        runtime.mkdir()
        shutil.copyfile(cli_dir / "dist/runtime/cli.js", runtime / "cli.js")
        with tarfile.open(bundle, "a") as tar:
            for item in sorted(rendered.rglob("*")):
                rel_path = item.relative_to(rendered).as_posix()
                info = tar.gettarinfo(str(item), arcname=f"grok-plugin/{rel_path}")
                info.uid = 0
                info.gid = 0
                info.uname = ""
                info.gname = ""
                info.mtime = 0
                if item.is_file():
                    with item.open("rb") as data:
                        tar.addfile(info, data)
                else:
                    tar.addfile(info)


def prepare(directory: Path, comparison: Path, revision: str, task: str) -> None:
    directory.parent.mkdir(parents=True, exist_ok=True)
    if directory.exists():
        raise FileExistsError(f"Choose a new comparison directory: {directory}")
    sha = resolve_revision(revision)
    repo = subprocess.check_output(
        ["git", "rev-parse", "--show-toplevel"], cwd=HARBOR, text=True
    ).strip()
    with TemporaryDirectory(dir=directory.parent) as temp:
        stage = Path(temp) / "prepared"
        stage.mkdir(mode=0o700)
        shutil.copyfile(comparison, stage / "comparison.json")
        snapshot: ComparisonSnapshot = document(stage / "comparison.json")
        materialize_fixture(snapshot, stage / "fixture", task)
        bundle = stage / "bundle.tar"
        if os.getenv("SAFEWORD_EVAL_CANDIDATE_PLUGINS") == "1":
            package_candidate_plugins(Path(repo), sha, bundle)
        else:
            with bundle.open("wb") as archive:
                subprocess.run(
                    ["git", "archive", sha, *BUNDLE_PATHS],
                    cwd=repo,
                    stdout=archive,
                    check=True,
                )
        if "antigravity" in snapshot["models"]:
            package_antigravity_plugin(Path(repo), sha, bundle)
        if "grok" in snapshot["models"]:
            package_grok_plugin(Path(repo), sha, bundle)
        with bundle.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        write_json(
            stage / "build.json",
            {"verified_commit": sha, "archive_sha256": digest, "fixture": task},
        )
        stage.rename(directory)


def launch(
    directory: Path,
    host: str,
    policy: str,
    budget: float,
    *,
    agent: str = "intake.agent:IntakeAgent",
    model: str | None = None,
) -> None:
    host = normalize_host(host)
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", policy):
        raise ValueError("Use an answer-key case name, without path separators")
    if not math.isfinite(budget) or budget <= 0:
        raise ValueError("Budget must be a positive, finite USD amount")
    snapshot: ComparisonSnapshot = document(directory / "comparison.json")
    if host not in snapshot["models"]:
        hint = (
            "; re-run resolve_comparison.py with --antigravity or --antigravity-model"
            if host == "antigravity"
            else "; re-run resolve_comparison.py with --grok or --grok-model"
            if host == "grok"
            else ""
        )
        raise ValueError(f"Comparison snapshot does not include {host}{hint}")
    auth = (
        Path(os.environ["SAFEWORD_EVAL_CODEX_REVIEW_AUTH"])
        .expanduser()
        .resolve(strict=True)
    )
    agy_auth = None
    if host == "antigravity":
        candidate = Path(
            os.environ.get("SAFEWORD_EVAL_AGY_AUTH") or DEFAULT_AGY_AUTH
        ).expanduser()
        if not candidate.is_file():
            raise FileNotFoundError(
                f"Missing Antigravity auth archive at {candidate}; run 'uv run --locked python -m intake.agy_auth login' once or set SAFEWORD_EVAL_AGY_AUTH"
            )
        agy_auth = candidate.resolve(strict=True)
    grok_auth = None
    if host == "grok":
        candidate = Path(
            os.environ.get("SAFEWORD_EVAL_GROK_AUTH") or DEFAULT_GROK_AUTH
        ).expanduser()
        if not candidate.is_file():
            raise FileNotFoundError(
                f"Missing Grok auth file at {candidate}; run 'uv run --locked python -m intake.grok_auth login' once or set SAFEWORD_EVAL_GROK_AUTH"
            )
        grok_auth = candidate.resolve(strict=True)
    if not os.environ.get("CLAUDE_CODE_OAUTH_TOKEN"):
        raise ValueError("Export CLAUDE_CODE_OAUTH_TOKEN for the local Claude account")
    answer_key = Path(
        os.environ.get("SAFEWORD_EVAL_ANSWER_KEY", HARBOR / "answer-key.json")
    ).resolve(strict=True)
    if policy in PAIRED_TASKS:
        expected_fixture = PAIRED_TASKS[policy]
        if document(directory / "build.json")["fixture"] != expected_fixture:
            raise ValueError(f"{policy} requires the {expected_fixture} fixture")
    if (
        agent == "intake.agent:IntakeAgent"
        and not document(answer_key).get(policy)
        and not (
            os.getenv("SAFEWORD_EVAL_DECISIONS") == "1" and decision_policy(policy)
        )
    ):
        raise ValueError(f"Missing answer key for {policy}")
    env = dict(
        os.environ,
        INTAKE_RUN=str(directory),
        ASSESS_HOST=host,
        SAFEWORD_EVAL_CODEX_REVIEW_AUTH=str(auth),
        **({"SAFEWORD_EVAL_AGY_AUTH": str(agy_auth)} if agy_auth else {}),
        **({"SAFEWORD_EVAL_GROK_AUTH": str(grok_auth)} if grok_auth else {}),
        ASSESS_BUDGET=str(budget),
        SAFEWORD_EVAL_TASK=policy,
        SAFEWORD_EVAL_ANSWER_KEY=str(answer_key),
        LANGSMITH_TRACING="false",
        CLAUDE_FORCE_OAUTH="1",
        PYTHONPATH=str(HARBOR),
    )
    for name in (
        "OPENAI_API_KEY",
        "CODEX_API_KEY",
        "ANTHROPIC_API_KEY",
        "ANTHROPIC_AUTH_TOKEN",
        "GEMINI_API_KEY",
        "GOOGLE_API_KEY",
        "CLAUDECODE",
        "CLAUDE_CODE_MAX_TURNS",
    ):
        env.pop(name, None)
    lane = directory / "trials" / policy / host
    lane.mkdir(parents=True, exist_ok=False)
    env["ASSESS_RELAY"] = str(lane / "relay")
    fixture = directory / "fixture"
    with (lane / "launch.log").open("w") as log:
        result = subprocess.run(
            [
                "uv",
                "run",
                "--locked",
                "harbor",
                "run",
                "--path",
                str(fixture),
                "--agent",
                agent,
                "--model",
                model or snapshot["models"][host],
                "--env",
                "docker",
                "-k",
                "1",
                "--jobs-dir",
                str(lane),
                "--job-name",
                "harbor",
            ],
            env=env,
            cwd=HARBOR,
            stdout=log,
            stderr=subprocess.STDOUT,
            check=False,
        )
    if (
        result.returncode
        or list(lane.glob("harbor/*/exception.txt"))
        or len(list(lane.glob("harbor/*/verifier/reward.json"))) != 1
    ):
        raise RuntimeError(
            f"Harbor did not complete this trial; see {lane / 'launch.log'}"
        )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    subs = parser.add_subparsers(dest="command", required=True)
    setup = subs.add_parser("prepare")
    setup.add_argument("directory", type=Path)
    setup.add_argument("--comparison", required=True, type=Path)
    setup.add_argument("--revision", default="HEAD")
    setup.add_argument(
        "--task",
        default="csv",
        help="csv, parcel, parcel-specified, bookmark, bookmark-specified, shift, shift-specified, cafe-waitlist, equipment-loans, or path to a trusted Harbor intake task",
    )
    trial = subs.add_parser("trial")
    trial.add_argument("directory", type=Path)
    trial.add_argument("host", choices=HOST_CHOICES)
    trial.add_argument("policy", help="Exact host-side answer-key case")
    trial.add_argument("--budget", type=float, default=3)
    args = parser.parse_args()
    try:
        if args.command == "prepare":
            prepare(args.directory.resolve(), args.comparison, args.revision, args.task)
        else:
            launch(args.directory.resolve(), args.host, args.policy, args.budget)
    except (
        TypeError,
        ValueError,
        RuntimeError,
        OSError,
        KeyError,
        subprocess.CalledProcessError,
    ) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
