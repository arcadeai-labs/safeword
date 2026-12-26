"""Create and verify a reusable Linux keyring archive for Antigravity Harbor trials."""

import argparse
import os
import shlex
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

BASE_IMAGE = "node:22.23.5-bookworm@sha256:7c400d78797d8cbe3f6bb21d2227b86af4cd24b0014cc9f62ff989cc16de988e"
AGY_HOME = "/root/intake-agy"
DEFAULT_AGY_AUTH = Path("~/.gemini/harbor-agy-auth.tar").expanduser()


def run_agy_script(agy_home: str = AGY_HOME) -> str:
    home = shlex.quote(agy_home)
    return (
        "#!/usr/bin/env bash\n"
        "set -euo pipefail\n"
        f"export HOME={home}\n"
        f"export XDG_DATA_HOME={home}/data\n"
        f"export XDG_CONFIG_HOME={home}/config\n"
        'mkdir -p "$HOME" "$XDG_DATA_HOME/keyrings" "$XDG_CONFIG_HOME"\n'
        'chmod 700 "$HOME" "$XDG_DATA_HOME" "$XDG_DATA_HOME/keyrings" "$XDG_CONFIG_HOME"\n'
        "runtime_dir=$(mktemp -d /tmp/agy-runtime.XXXXXX)\n"
        'chmod 700 "$runtime_dir"\n'
        "trap 'rm -rf \"$runtime_dir\"' EXIT\n"
        'export XDG_RUNTIME_DIR="$runtime_dir"\n'
        "exec dbus-run-session -- bash -c '\n"
        '  eval "$(printf "\\n" | gnome-keyring-daemon --unlock --components=secrets)"\n'
        '  exec agy "$@"\n'
        '\' -- "$@"\n'
    )


def ensure_auth_image() -> str:
    tag = "safeword-harbor-agy-auth:latest"
    dockerfile = (
        f"FROM {BASE_IMAGE}\n"
        "RUN apt-get update && apt-get install -y --no-install-recommends dbus gnome-keyring "
        "&& rm -rf /var/lib/apt/lists/* "
        "&& curl -fsSL https://antigravity.google/cli/install.sh | bash -s -- --dir /usr/local/bin\n"
    )
    subprocess.run(
        ["docker", "build", "-q", "-t", tag, "-"],
        input=dockerfile,
        text=True,
        check=True,
    )
    return tag


def login(output: Path) -> None:
    image = ensure_auth_image()
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="harbor-agy-login-") as temp:
        stage = Path(temp)
        stage.chmod(0o700)
        wrapper = stage / "run-agy.sh"
        wrapper.write_text(run_agy_script())
        wrapper.chmod(0o755)
        tty_flags = ["-it"] if sys.stdin.isatty() and sys.stdout.isatty() else ["-i"]
        inner = (
            "set -euo pipefail\n"
            "/work/run-agy.sh login --no-browser\n"
            "/work/run-agy.sh login --status\n"
            f"tar -C {shlex.quote(AGY_HOME)} "
            "--exclude='.gemini/antigravity-cli/cache' "
            "--exclude='.gemini/antigravity-cli/crashes' "
            "--exclude='.gemini/antigravity-cli/daemon' "
            "--exclude='.gemini/antigravity-cli/log' "
            "-cf /work/auth.tar data .gemini 2>/dev/null || "
            f"tar -C {shlex.quote(AGY_HOME)} -cf /work/auth.tar data\n"
            "chmod 600 /work/auth.tar\n"
        )
        subprocess.run(
            [
                "docker",
                "run",
                "--rm",
                *tty_flags,
                "-v",
                f"{stage}:/work",
                image,
                "bash",
                "-c",
                inner,
            ],
            check=True,
        )
        pending = output.with_suffix(".tmp")
        pending.write_bytes((stage / "auth.tar").read_bytes())
        pending.chmod(0o600)
        pending.replace(output)
    print(f"Saved Antigravity Harbor auth archive to {output}")


def status(archive: Path) -> None:
    resolved = archive.expanduser().resolve(strict=True)
    image = ensure_auth_image()
    with TemporaryDirectory(prefix="harbor-agy-status-") as temp:
        stage = Path(temp)
        stage.chmod(0o700)
        wrapper = stage / "run-agy.sh"
        wrapper.write_text(run_agy_script())
        wrapper.chmod(0o755)
        (stage / "auth.tar").write_bytes(resolved.read_bytes())
        (stage / "auth.tar").chmod(0o600)
        inner = (
            "set -euo pipefail\n"
            f"mkdir -p {shlex.quote(AGY_HOME)} && chmod 700 {shlex.quote(AGY_HOME)}\n"
            f"tar -xf /work/auth.tar -C {shlex.quote(AGY_HOME)}\n"
            "/work/run-agy.sh login --status\n"
            "/work/run-agy.sh --version\n"
        )
        subprocess.run(
            [
                "docker",
                "run",
                "--rm",
                "-v",
                f"{stage}:/work:ro",
                image,
                "bash",
                "-c",
                inner,
            ],
            check=True,
        )
    print(f"Antigravity Harbor auth archive is signed in: {resolved}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    subs = parser.add_subparsers(dest="command", required=True)
    login_cmd = subs.add_parser(
        "login",
        help="Run agy login --no-browser in Docker and save a 0600 auth archive",
    )
    login_cmd.add_argument(
        "output",
        nargs="?",
        type=Path,
        default=Path(os.environ.get("SAFEWORD_EVAL_AGY_AUTH", DEFAULT_AGY_AUTH)),
    )
    status_cmd = subs.add_parser(
        "status", help="Verify a saved Antigravity Harbor auth archive in Docker"
    )
    status_cmd.add_argument(
        "archive",
        nargs="?",
        type=Path,
        default=Path(os.environ.get("SAFEWORD_EVAL_AGY_AUTH", DEFAULT_AGY_AUTH)),
    )
    args = parser.parse_args()
    try:
        if args.command == "login":
            login(args.output.expanduser().resolve())
        else:
            status(args.archive)
    except (OSError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
