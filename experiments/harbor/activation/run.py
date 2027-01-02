"""Collect read-only Claude Code activation trials. Logs stay under jobs/."""

import asyncio
import hashlib
import json
import os
import random
import shutil
import sys
import tempfile
import time
from pathlib import Path

from formal_bench.agent import MODEL
from reconcile_bench.agent import session_result

from activation.cases import ARMS, CASES, REPEATS, F, S, prompt

HERE = Path(__file__).resolve().parent
PLUGIN = HERE.parents[2] / "plugin"
EXCLUDE = {"audit", "verify", "quality-review"}


def digest(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def snapshot(folder):
    return {
        str(p.relative_to(folder)): digest(p)
        for p in sorted(folder.rglob("*"))
        if p.is_file()
    }


def copy_plugin(root):
    root.mkdir()
    bundle = root / "plugin"
    (bundle / ".claude-plugin").mkdir(parents=True)
    shutil.copy(PLUGIN / ".claude-plugin/plugin.json", bundle / ".claude-plugin")
    for skill in (PLUGIN / "skills").iterdir():
        if skill.is_dir() and skill.name not in EXCLUDE:
            assert "!`" not in (skill / "SKILL.md").read_text()
            shutil.copytree(skill, bundle / "skills" / skill.name)


def prepare(root):
    copy_plugin(root)
    bundle = root / "plugin"
    order = [(c, n, a) for n in range(REPEATS) for c in CASES for a in ARMS]
    random.Random(231230).shuffle(order)
    freeze = {
        "model": MODEL,
        "files": snapshot(bundle),
        "rules": {f: digest(HERE / f) for f in ("PLAN.md", "cases.py", "run.py")},
        "order": order,
    }
    (root / "freeze.json").write_text(json.dumps(freeze, sort_keys=True))


def parse(events):
    (init,) = [e for e in events if e.get("subtype") == "init"]
    result = session_result(events)
    calls = []
    results = {}
    for e in events:
        for part in e.get("message", {}).get("content", []):
            if not isinstance(part, dict):
                continue
            if e["type"] == "assistant" and part["type"] == "tool_use":
                calls.append(part)
            if e["type"] == "user" and part["type"] == "tool_result":
                results[part["tool_use_id"]] = part
    trace = []
    for call in calls:
        reply = results.get(call["id"], {})
        ok = bool(reply) and not reply.get("is_error")
        args = call["input"]
        tool = call["name"]
        if tool == "Skill":
            name = args.get("skill", "")
            ok = ok and reply.get("content") == "Launching skill: " + name
        else:
            assert tool == "Read"
            path = Path(args.get("file_path", ""))
            name = "/".join(path.parts[-2:]) if path.name == "SKILL.md" else path.name
        trace.append([tool, name, ok])
    return {
        "skills": sorted(s for s in init["skills"] if s.startswith("safeword:")),
        "version": init["claude_code_version"],
        "model": init["model"],
        "tools": sorted(init["tools"]),
        "trace": trace,
        "answer": result.get("result", ""),
        "cost": result["total_cost_usd"],
        "error": result.get("is_error", False),
        "denials": len(result.get("permission_denials", [])),
        "models": list(result["modelUsage"]),
    }


async def trial(root, case, n, arm):
    control = case == "control"
    text = (
        (
            "Use Skill to invoke safeword:scope-discovery and safeword:formal-methods. "
            if arm != "absent"
            else ""
        )
        + "Read note.txt and return only the color."
        if control
        else prompt(case, arm)
    )
    note = "green" if control else CASES[case][2]
    return await collect(root, case, n, arm, text, note)


async def collect(root, case, n, arm, text, note, handbook=""):
    out = root / f"{case}-{n}-{arm}"
    out.mkdir()
    (out / "prompt.txt").write_text(text)
    start = time.monotonic()
    with tempfile.TemporaryDirectory() as tmp:
        cwd = Path(tmp)
        plugin = cwd / "plugin"
        shutil.copytree(root / "plugin", plugin)
        if arm == "absent":
            for name in (S, F):
                shutil.rmtree(plugin / "skills" / name.split(":")[1])
        (cwd / "note.txt").write_text(note)
        cmd = [
            "claude",
            "-p",
            "--model",
            MODEL,
            "--effort",
            "medium",
            "--output-format",
            "stream-json",
            "--verbose",
            "--no-session-persistence",
            "--setting-sources",
            "",
            "--strict-mcp-config",
            "--restricted",
            "--plugin-dir",
            str(plugin),
            "--tools",
            "Skill,Read",
            "--allowedTools",
            "Skill(safeword:*)",
            "Read",
            "--max-budget-usd",
            "0.45",
        ]
        if handbook:
            cmd.extend(["--append-system-prompt", handbook])
            (out / "handbook.txt").write_text(handbook)
        env = {
            k: v
            for k, v in os.environ.items()
            if k
            not in {"CLAUDECODE", "CLAUDE_SESSION_ID", "CODEX_THREAD_ID", "PYTHONPATH"}
        }
        with (out / "raw.jsonl").open("wb") as log, (out / "stderr").open("wb") as err:
            proc = await asyncio.create_subprocess_exec(
                *cmd, cwd=cwd, env=env, stdin=-1, stdout=log, stderr=err
            )
            try:
                await asyncio.wait_for(proc.communicate(text.encode()), 155)
            finally:
                if proc.returncode is None:
                    proc.kill()
                    await proc.wait()
    row = parse(
        [json.loads(line) for line in (out / "raw.jsonl").read_text().splitlines()]
    )
    row.update(
        case=case,
        repeat=n,
        arm=arm,
        seconds=time.monotonic() - start,
        exit=proc.returncode,
    )
    (out / "row.json").write_text(json.dumps(row))
    return row


def validate(row, available):
    assert (
        row["model"] == MODEL
        and row["models"] == [MODEL]
        and row["tools"] == ["Read", "Skill"]
    )
    assert row["version"] == available["version"]
    assert set(row["skills"]) == set(available["skills"]) - (
        {S, F} if row["arm"] == "absent" else set()
    )
    assert not row["error"] and row["exit"] == 0 and row["answer"]


async def main(root):
    prepare(root)
    frozen = json.loads((root / "freeze.json").read_text())
    loaded = await trial(root, "control", 0, "explicit")
    empty = await trial(root, "control", 0, "absent")
    for row in (loaded, empty):
        validate(row, loaded)
        assert (
            row["answer"].strip().lower() == "green"
            and ["Read", "note.txt", True] in row["trace"]
        )
        assert not row["denials"]
    assert {S, F} <= set(loaded["skills"])
    assert all(["Skill", s, True] in loaded["trace"] for s in (S, F))
    print(
        "Controls passed",
        loaded["version"],
        len(loaded["skills"]),
        len(empty["skills"]),
        flush=True,
    )
    sem = asyncio.Semaphore(5)

    async def one(key):
        async with sem:
            row = await trial(root, *key)
            validate(row, loaded)
            print("complete", *key, flush=True)

    errors = await asyncio.gather(
        *(one(key) for key in frozen["order"]), return_exceptions=True
    )
    assert snapshot(root / "plugin") == frozen["files"]
    for key, error in zip(frozen["order"], errors):
        if error:
            print(key, repr(error))
    if any(errors):
        raise RuntimeError("Inspect incomplete sessions before scoring")


if __name__ == "__main__":
    asyncio.run(main(Path(sys.argv[1]).resolve()))
