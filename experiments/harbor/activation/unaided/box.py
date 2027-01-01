"""One disposable Linux checkout per review. No host filesystem is mounted."""

import json
import subprocess
from contextlib import contextmanager
from pathlib import Path

from activation.live.runner import IMAGE
from activation.unaided.cases import SOURCE, patch

ROOT = Path(__file__).resolve().parents[4]
WORK = "/tmp/repo"
CAPTURE = """import os,json,pathlib
base=pathlib.Path('.')
out={}
for root,dirs,files in os.walk('.'):
 dirs[:]=[d for d in dirs if d not in {'.git','node_modules'}]
 for name in files:
  p=pathlib.Path(root)/name
  if p.is_symlink() or not p.is_file() or p.stat().st_size>64000: continue
  if str(p) in tracked:continue
  try: out[str(p)]=p.read_text()
  except UnicodeError: continue
print(json.dumps(out))
"""


def tree(root, *, exclude_tests=False):
    dest = root / "source.tar"
    with dest.open("wb") as f:
        subprocess.run(
            [
                "git",
                "archive",
                SOURCE,
                "packages/cli/src",
                "packages/cli/package.json",
                "packages/cli/templates",
                *([":(exclude)packages/cli/src/**/*.test.ts"] if exclude_tests else []),
            ],
            cwd=ROOT,
            stdout=f,
            check=True,
        )
    subprocess.run(
        [
            "tar",
            "-rhf",
            dest.resolve(),
            *(
                "packages/cli/node_modules/" + d
                for d in ("yaml", "smol-toml", "jsonc-parser")
            ),
        ],
        cwd=ROOT,
        check=True,
    )
    return dest


def call(box, cmd, stdin=b"", *, cwd=WORK, check=True):
    return subprocess.run(
        ["docker", "exec", "-i", "-w", cwd, box, "timeout", "18", "sh", "-c", cmd],
        input=stdin,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        timeout=32,
        check=check,
    )


def run(box, code):
    result = call(box, code, check=False)
    return {
        "code": code,
        "status": result.returncode,
        "output": result.stdout.decode(errors="replace")[:6500],
    }


def save(box, path, body):
    call(box, "cat > " + path, body.encode())


@contextmanager
def project(archive, case, *, edit=patch):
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
            "mkdir repo && cd repo && tar xf - 2>/dev/null && git init -q && git add packages/cli/src packages/cli/templates packages/cli/package.json && git -c user.email=review@example.invalid -c user.name=review commit -qm baseline",
            archive.read_bytes(),
            cwd="/tmp",
        )
        path, before, after = edit(case)
        source = call(box, "cat " + path).stdout.decode()
        assert source.count(before) == 1, (path, before)
        save(box, path, source.replace(before, after))
        yield box
    finally:
        subprocess.run(
            ["docker", "rm", "-f", box], stdout=subprocess.DEVNULL, check=False
        )


def files(box):
    script = (
        "import subprocess; tracked=set(subprocess.check_output(['git','ls-files'],text=True).splitlines())\n"
        + CAPTURE
    )
    return json.loads(call(box, "python3 -", script.encode()).stdout)
