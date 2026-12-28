"""Resolve signed-in models and freeze their rates for one Harbor comparison."""

import argparse
import json
import os
import re
import select
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, TypedDict

from intake.agy_auth import resolve_antigravity_linux_release
from intake.grok_auth import resolve_grok_linux_release

ROOT = Path(__file__).resolve().parent
DEFAULT_ANTIGRAVITY_MODEL = "gemini-4-carbon-medium"
DEFAULT_GROK_MODEL = "grok-4.6"
ANSI_ESCAPE = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")


def grok_catalog() -> set[str]:
    result = subprocess.run(
        ["grok", "models"],
        text=True,
        capture_output=True,
        check=False,
    )
    if result.returncode:
        raise RuntimeError(
            (result.stderr or result.stdout or "grok models failed").strip()
        )
    models: set[str] = set()
    for raw in ANSI_ESCAPE.sub("", result.stdout).replace("\r", "\n").splitlines():
        match = re.search(r"\bgrok-\d+(?:\.\d+)?\b", raw.strip())
        if match:
            models.add(match.group(0))
    if not models:
        raise RuntimeError("Grok did not return its model catalog")
    return models


def antigravity_catalog() -> set[str]:
    result = subprocess.run(
        ["agy", "models"],
        text=True,
        capture_output=True,
        check=False,
    )
    if result.returncode:
        raise RuntimeError(
            (result.stderr or result.stdout or "agy models failed").strip()
        )
    models: set[str] = set()
    for raw in ANSI_ESCAPE.sub("", result.stdout).replace("\r", "\n").splitlines():
        parts = raw.strip().split(None, 1)
        if len(parts) == 2 and re.fullmatch(r"[a-z0-9][a-z0-9._-]*", parts[0]):
            models.add(parts[0])
    if not models:
        raise RuntimeError("Antigravity did not return its model catalog")
    return models


class ClaudeProbe(TypedDict):
    model: str
    preflight_cost_usd: float | None


def latest_codex(models: list[dict[str, Any]], family: str) -> str:
    def version(entry: dict[str, Any]) -> tuple[int, ...]:
        name = entry.get("model", "")
        match = re.fullmatch(rf"gpt-(\d+(?:\.\d+)*)-{re.escape(family)}", name)
        return (
            tuple(map(int, match[1].split(".")))
            if match and not entry.get("hidden")
            else ()
        )

    visible = [entry for entry in models if version(entry)]
    if not visible:
        raise ValueError(f"The signed-in Codex catalog has no {family} model")
    selected: str = max(visible, key=version)["model"]
    return selected


def codex_catalog() -> list[dict[str, Any]]:
    with TemporaryDirectory(prefix="harbor-model-catalog-") as directory:
        env = os.environ.copy()
        auth = env.get("SAFEWORD_EVAL_CODEX_REVIEW_AUTH")
        if auth:
            target = Path(directory) / "auth.json"
            shutil.copyfile(Path(auth).expanduser(), target)
            target.chmod(0o600)
            env["CODEX_HOME"] = directory
            env.pop("OPENAI_API_KEY", None)
            env.pop("CODEX_API_KEY", None)
        with subprocess.Popen(
            ["codex", "app-server", "--stdio"],
            env=env,
            cwd=directory,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            bufsize=0,
        ) as process:
            writer, reader = process.stdin, process.stdout
            assert writer is not None and reader is not None

            def send(
                method: str,
                params: dict[str, object] | None = None,
                request_id: int | None = None,
            ) -> None:
                payload: dict[str, object] = {"method": method}
                if params is not None:
                    payload["params"] = params
                if request_id is not None:
                    payload["id"] = request_id
                writer.write(json.dumps(payload).encode() + b"\n")

            def result(request_id: int) -> dict[str, Any]:
                while select.select([reader], [], [], 15)[0]:
                    line = reader.readline()
                    if not line:
                        break
                    response = json.loads(line)
                    if response.get("id") == request_id:
                        if "result" not in response:
                            raise RuntimeError(
                                "Codex rejected the model-catalog preflight"
                            )
                        page: dict[str, Any] = response["result"]
                        return page
                raise RuntimeError("Codex did not return its model catalog")

            try:
                send(
                    "initialize",
                    {"clientInfo": {"name": "safeword_harbor", "version": "1"}},
                    1,
                )
                result(1)
                send("initialized")
                models = []
                cursor = None
                for request_id in range(2, 102):
                    params: dict[str, object] = {
                        "limit": 100,
                        **({"cursor": cursor} if cursor else {}),
                    }
                    send("model/list", params, request_id)
                    page = result(request_id)
                    models.extend(page["data"])
                    cursor = page.get("nextCursor")
                    if not cursor:
                        return models
                raise RuntimeError("Codex returned too many model catalog pages")
            finally:
                process.terminate()


def resolve_claude(family: str) -> ClaudeProbe:
    with TemporaryDirectory(prefix="harbor-model-probe-") as directory:
        result = subprocess.run(
            [
                "claude",
                "-p",
                "--model",
                family,
                "--no-session-persistence",
                "--setting-sources",
                "",
                "--tools",
                "",
                "--strict-mcp-config",
                "--output-format",
                "json",
                "--max-budget-usd",
                "0.08",
            ],
            input="Reply OK.",
            text=True,
            capture_output=True,
            cwd=directory,
            check=False,
        )
    try:
        response = json.loads(result.stdout)
        models = list(response.get("modelUsage", {}))
    except (ValueError, AttributeError):
        models = []
    if result.returncode or len(models) != 1:
        raise RuntimeError(f"Could not resolve Claude {family} to one runnable model")
    return {"model": models[0], "preflight_cost_usd": response.get("total_cost_usd")}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument(
        "--rates",
        type=Path,
        default=os.getenv("SAFEWORD_EVAL_PROVIDER_RATES")
        or ROOT / "provider-rates.json",
    )
    parser.add_argument(
        "--author", default=os.getenv("SAFEWORD_EVAL_CLAUDE_FAMILY") or "haiku"
    )
    parser.add_argument(
        "--claude-reviewer",
        default=os.getenv("SAFEWORD_EVAL_CLAUDE_REVIEWER_FAMILY") or "opus",
    )
    parser.add_argument(
        "--codex-family", default=os.getenv("SAFEWORD_EVAL_CODEX_FAMILY") or "sol"
    )
    parser.add_argument("--codex-model", help="use this model, not the newest one")
    parser.add_argument(
        "--antigravity",
        action="store_true",
        help=f"include Antigravity with the default model ({DEFAULT_ANTIGRAVITY_MODEL})",
    )
    parser.add_argument(
        "--antigravity-model",
        help="include Antigravity with this model slug",
    )
    parser.add_argument(
        "--grok",
        action="store_true",
        help=f"include Grok Build with the default model ({DEFAULT_GROK_MODEL})",
    )
    parser.add_argument("--grok-model", help="include Grok Build with this model slug")
    args = parser.parse_args()
    pricing = json.loads(args.rates.read_text())
    claude = {
        family: resolve_claude(family)
        for family in dict.fromkeys((args.author, args.claude_reviewer))
    }
    models = {
        "author": claude[args.author]["model"],
        "claude": claude[args.claude_reviewer]["model"],
    }
    if os.environ.get("SAFEWORD_EVAL_CODEX_REVIEW_AUTH"):
        models["codex"] = args.codex_model or latest_codex(
            codex_catalog(), args.codex_family
        )
    agy_requested = args.antigravity_model or (
        DEFAULT_ANTIGRAVITY_MODEL if args.antigravity else None
    )
    agy_release = None
    if agy_requested:
        available = antigravity_catalog()
        if agy_requested not in available:
            raise ValueError(
                f"The signed-in Antigravity catalog has no {agy_requested} model"
            )
        agy_release = resolve_antigravity_linux_release()
        models["antigravity"] = agy_requested
    grok_requested = args.grok_model or (DEFAULT_GROK_MODEL if args.grok else None)
    grok_release = None
    if grok_requested:
        available = grok_catalog()
        if grok_requested not in available:
            raise ValueError(
                f"The signed-in Grok catalog has no {grok_requested} model"
            )
        grok_release = resolve_grok_linux_release()
        models["grok"] = grok_requested
    missing = set(models.values()) - pricing["models"].keys()
    if missing:
        raise RuntimeError(
            f"Verify and enter provider rates for {', '.join(sorted(missing))} in {args.rates}"
        )
    versions = {
        "claude": subprocess.check_output(["claude", "--version"], text=True).split()[0]
    }
    if "codex" in models:
        versions["codex"] = subprocess.check_output(
            ["codex", "--version"], text=True
        ).split()[-1]
    if agy_release is not None:
        versions["antigravity"] = agy_release["version"]
    if grok_release is not None:
        versions["grok"] = grok_release["version"]
    if any(
        not re.fullmatch(r"\d+\.\d+\.\d+", version) for version in versions.values()
    ):
        raise RuntimeError("Could not determine the pinned Harbor CLI versions")
    snapshot: dict[str, object] = {
        "models": models,
        "pricing": pricing,
        "versions": versions,
        "preflight": claude,
    }
    if agy_release is not None:
        snapshot["antigravity_release"] = {
            "linux_amd64": agy_release["linux_amd64"],
            "linux_arm64": agy_release["linux_arm64"],
        }
    if grok_release is not None:
        snapshot["grok_release"] = {
            "linux_amd64": grok_release["linux_amd64"],
            "linux_arm64": grok_release["linux_arm64"],
        }
    args.output.write_text(json.dumps(snapshot, indent=2) + "\n")


if __name__ == "__main__":
    main()
