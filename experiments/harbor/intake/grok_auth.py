"""Create and verify a reusable Grok Build account file for Harbor trials."""

import argparse
import os
import re
import shlex
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import TypedDict

BASE_IMAGE = "node:22.23.5-bookworm@sha256:7c400d78797d8cbe3f6bb21d2227b86af4cd24b0014cc9f62ff989cc16de988e"
GROK_HOME = "/root/intake-grok"
DEFAULT_GROK_AUTH = Path("~/.grok/harbor-grok-auth.json").expanduser()
GROK_FEEDS = (
    "https://x.ai/cli/unified",
    "https://storage.googleapis.com/grok-build-public-artifacts/cli/unified",
)
GROK_URL_PATTERN = re.compile(
    r"https://(?:x\.ai/cli/unified|storage\.googleapis\.com/grok-build-public-artifacts/cli/unified)/agent-host-\d+\.\d+\.\d+-linux-(?:x86_64|aarch64)"
)
GROK_SHA256_PATTERN = re.compile(r"[0-9a-f]{64}")
GROK_ARCHES = {"linux_amd64": "linux-x86_64", "linux_arm64": "linux-aarch64"}


class GrokArtifact(TypedDict):
    url: str
    sha256: str


class GrokRelease(TypedDict):
    version: str
    linux_amd64: GrokArtifact
    linux_arm64: GrokArtifact


def validate_grok_artifact(arch: str, entry: object) -> GrokArtifact:
    if arch not in GROK_ARCHES:
        raise ValueError(f"Unknown Grok Linux architecture: {arch}")
    if not isinstance(entry, dict):
        raise TypeError(f"Missing Grok {arch} release artifact metadata")
    url = entry.get("url")
    sha256 = entry.get("sha256")
    if (
        not isinstance(url, str)
        or not GROK_URL_PATTERN.fullmatch(url)
        or any(
            segment in ("", ".", "..")
            for segment in url.removeprefix("https://").split("/")
        )
        or not url.endswith(GROK_ARCHES[arch])
    ):
        raise ValueError(f"Untrusted Grok {arch} artifact URL: {url!r}")
    if not isinstance(sha256, str) or not GROK_SHA256_PATTERN.fullmatch(sha256):
        raise ValueError(f"Invalid Grok {arch} SHA-256 digest")
    return {"url": url, "sha256": sha256}


def _fetch(path: str) -> str:
    errors: list[str] = []
    for feed in GROK_FEEDS:
        try:
            with urllib.request.urlopen(f"{feed}/{path}", timeout=15) as response:
                content: bytes = response.read()
                return content.decode("utf-8")
        except (urllib.error.URLError, TimeoutError, UnicodeError) as error:
            errors.append(f"{feed}/{path}: {error}")
    raise RuntimeError(
        "Could not read the Grok unified release feed: " + "; ".join(errors)
    )


def resolve_grok_linux_release() -> GrokRelease:
    version = _fetch("latest").strip()
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise RuntimeError(f"Invalid Grok unified release version: {version!r}")
    artifacts: dict[str, GrokArtifact] = {}
    for arch, platform in GROK_ARCHES.items():
        digest = _fetch(f"agent-host-{version}-{platform}.sha256").split()[0]
        artifacts[arch] = validate_grok_artifact(
            arch,
            {
                "url": f"{GROK_FEEDS[0]}/agent-host-{version}-{platform}",
                "sha256": digest,
            },
        )
    return {
        "version": version,
        "linux_amd64": artifacts["linux_amd64"],
        "linux_arm64": artifacts["linux_arm64"],
    }


def ensure_auth_image() -> str:
    release = resolve_grok_linux_release()
    version = release["version"]
    amd64 = release["linux_amd64"]
    arm64 = release["linux_arm64"]
    tag = f"safeword-harbor-grok-auth:{version}"
    dockerfile = (
        f"FROM {BASE_IMAGE}\n"
        "RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl "
        "&& rm -rf /var/lib/apt/lists/* "
        '  && case "$(uname -m)" in '
        f"       x86_64|amd64) grok_url={shlex.quote(amd64['url'])}; grok_sha={shlex.quote(amd64['sha256'])} ;; "
        f"       aarch64|arm64) grok_url={shlex.quote(arm64['url'])}; grok_sha={shlex.quote(arm64['sha256'])} ;; "
        '       *) echo "Unsupported Linux architecture: $(uname -m)" >&2; exit 1 ;; '
        "     esac "
        '  && curl -fsSL "$grok_url" -o /tmp/grok '
        '  && printf "%s  %s\\n" "$grok_sha" /tmp/grok | sha256sum -c - '
        "  && install -m 755 /tmp/grok /usr/local/bin/grok "
        "  && rm -f /tmp/grok "
        f"  && [ \"$(grok --version | awk '{{print $2}}')\" = {shlex.quote(version)} ]\n"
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
    with TemporaryDirectory(prefix="harbor-grok-login-") as temp:
        stage = Path(temp)
        stage.chmod(0o700)
        host_uid = os.getuid()
        host_gid = os.getgid()
        inner = (
            "set -euo pipefail\n"
            f"mkdir -p {shlex.quote(GROK_HOME)} && chmod 700 {shlex.quote(GROK_HOME)}\n"
            f"export GROK_HOME={shlex.quote(GROK_HOME)}\n"
            "grok login --device-auth\n"
            f"test -s {shlex.quote(GROK_HOME)}/auth.json\n"
            f"cp {shlex.quote(GROK_HOME)}/auth.json /work/auth.json\n"
            "chmod 600 /work/auth.json\n"
            f"chown {host_uid}:{host_gid} /work/auth.json\n"
        )
        docker_flags = ["-it"] if sys.stdin.isatty() and sys.stdout.isatty() else ["-i"]
        proc = subprocess.Popen(
            [
                "docker",
                "run",
                "--rm",
                *docker_flags,
                "-v",
                f"{stage}:/work",
                image,
                "bash",
                "-c",
                inner,
            ]
        )
        try:
            proc.wait()
        except BaseException:
            proc.terminate()
            proc.wait()
            raise
        if proc.returncode != 0:
            raise subprocess.CalledProcessError(proc.returncode, proc.args)
        pending = output.with_suffix(".tmp")
        fd = os.open(pending, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "wb") as handle:
            handle.write((stage / "auth.json").read_bytes())
        pending.chmod(0o600)
        pending.replace(output)
    print(f"Saved Grok Harbor auth file to {output}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    subs = parser.add_subparsers(dest="command", required=True)
    login_cmd = subs.add_parser(
        "login",
        help="Sign in to Grok Build inside Docker and save a 0600 auth file",
    )
    login_cmd.add_argument(
        "output",
        nargs="?",
        type=Path,
        default=Path(os.environ.get("SAFEWORD_EVAL_GROK_AUTH") or DEFAULT_GROK_AUTH),
    )
    args = parser.parse_args()
    try:
        login(args.output.expanduser().resolve())
    except (OSError, subprocess.CalledProcessError, RuntimeError, ValueError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
