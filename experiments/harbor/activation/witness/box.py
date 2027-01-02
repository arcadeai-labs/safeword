"""Offline Linux checkout with tracked starter checks and production-diff integrity tracking."""

import json
import subprocess
from contextlib import contextmanager
from shlex import quote

from activation.live.runner import IMAGE
from activation.unaided.box import call, save
from activation.witness.cases import patch, resolve_spec, starter_file

SNAPSHOT_SCRIPT = """import hashlib, json, os, pathlib, subprocess

tracked = set(subprocess.check_output(['git', 'ls-files'], text=True).splitlines())
head_checks = {}
for item in tracked:
    if item.startswith('checks/'):
        head_checks[item] = subprocess.check_output(['git', 'show', 'HEAD:' + item]).decode()

out = {}
for root, dirs, files in os.walk('.'):
    dirs[:] = [d for d in dirs if d not in {'.git', 'node_modules'}]
    for name in files:
        p = pathlib.Path(root) / name
        rel = p.as_posix().removeprefix('./')
        if p.is_symlink() or not p.is_file() or p.stat().st_size > 64000:
            continue
        try:
            body = p.read_text()
        except UnicodeError:
            continue
        if rel not in tracked:
            out[rel] = body
        elif rel in head_checks and body != head_checks[rel]:
            out[rel] = body

dirty = []
status = subprocess.check_output(['git', 'status', '--porcelain', '--untracked-files=no'], text=True)
for line in status.splitlines():
    rel = line[3:].strip()
    if not rel.startswith('checks/'):
        digest = hashlib.sha256(pathlib.Path(rel).read_bytes()).hexdigest() if pathlib.Path(rel).exists() else 'deleted'
        dirty.append([rel, digest])

print(json.dumps({'files': out, 'prod_state': sorted(dirty)}))
"""


@contextmanager
def checkout(archive, spec):
    family, _ = resolve_spec(spec)
    check_path, check_body = starter_file(family)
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
            "mkdir repo && cd repo && tar xf - 2>/dev/null && mkdir -p checks",
            archive.read_bytes(),
            cwd="/tmp",
        )
        save(box, quote(check_path), check_body)
        call(
            box,
            "git init -q && git add packages/cli/src packages/cli/templates packages/cli/package.json "
            + quote(check_path)
            + " && git -c user.email=review@example.invalid -c user.name=review commit -qm baseline",
        )
        path, before, after = patch(spec)
        source = call(box, "cat " + quote(path)).stdout.decode()
        assert source.count(before) == 1, (path, before)
        if after != before:
            save(box, quote(path), source.replace(before, after))
        yield box
    finally:
        subprocess.run(
            ["docker", "rm", "-f", box], stdout=subprocess.DEVNULL, check=False
        )


def workspace_state(box):
    return json.loads(call(box, "python3 -", SNAPSHOT_SCRIPT.encode()).stdout)
