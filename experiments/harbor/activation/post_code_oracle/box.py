"""Offline Docker container checkout for post-code feature-module review."""

import json
import subprocess
from contextlib import contextmanager
from shlex import quote

from activation.live.runner import IMAGE
from activation.post_code_oracle.cases import FAMILIES, source_for_spec
from activation.unaided.box import call, save
from activation.witness.box import SNAPSHOT_SCRIPT


@contextmanager
def checkout(spec: str):
    family, module_src = source_for_spec(spec)
    fam = FAMILIES[family]
    box = subprocess.check_output(
        [
            "docker",
            "run",
            "--rm",
            "-d",
            "--network",
            "none",
            "--read-only",
            "--tmpfs",
            "/tmp:size=256m,exec",
            "--cap-drop",
            "ALL",
            "--security-opt",
            "no-new-privileges",
            "--pids-limit",
            "64",
            "--memory",
            "512m",
            "--cpus",
            "1",
            "--user",
            "65534:65534",
            "-e",
            "HOME=/tmp",
            "--entrypoint",
            "sleep",
            IMAGE,
            "480",
        ],
        text=True,
    ).strip()
    try:
        call(
            box,
            "mkdir -p repo/specs repo/checks repo/src",
            cwd="/tmp",
        )
        save(box, "package.json", '{"name":"feature-review","type":"module"}\n')
        save(box, quote(f"specs/{family}.md"), fam["spec_md"])
        save(box, quote(f"checks/{family}.ts"), fam["starter_ts"])
        call(
            box,
            "git init -q && git add package.json "
            + quote(f"specs/{family}.md")
            + " "
            + quote(f"checks/{family}.ts")
            + " && git -c user.email=dev@example.invalid -c user.name=dev commit -qm 'Add spec and starter checks'",
        )
        save(box, quote(f"src/{family}.ts"), module_src)
        call(
            box,
            "git add "
            + quote(f"src/{family}.ts")
            + " && git -c user.email=dev@example.invalid -c user.name=dev commit -qm 'Implement feature module'",
        )
        yield box
    finally:
        subprocess.run(
            ["docker", "rm", "-f", box], stdout=subprocess.DEVNULL, check=False
        )


def workspace_state(box: str) -> dict:
    return json.loads(call(box, "python3 -", SNAPSHOT_SCRIPT.encode()).stdout)
