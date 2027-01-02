"""Collect native skill calls and interactive offline executions."""

import asyncio
import json
import os
import random
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from activation.cases import F
from activation.live.cases import TASKS, expected, inputs, table
from activation.live.runner import IMAGE, execute
from activation.run import MODEL, copy_plugin, digest, session_result, snapshot

HERE = Path(__file__).resolve().parent
TOOL = "mcp__lab__python"


async def collect(
    root,
    case,
    n,
    arm,
    text,
    note,
    *,
    server="activation.live.runner",
    tool=TOOL,
    limit=190,
):
    out = root / f"{case}-{n}-{arm}"
    out.mkdir()
    start = time.monotonic()
    with tempfile.TemporaryDirectory() as tmp:
        cwd = Path(tmp)
        plugin = cwd / "plugin"
        shutil.copytree(root / "plugin", plugin)
        (cwd / "note.txt").write_text(note)
        config = {
            "mcpServers": {
                "lab": {
                    "command": sys.executable,
                    "args": [
                        "-m",
                        server,
                        case,
                        str(out.resolve() / "runs.jsonl"),
                    ],
                    "env": {"PYTHONPATH": str(HERE.parents[1])},
                }
            }
        }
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
            "--mcp-config",
            json.dumps(config),
            "--restricted",
            "--plugin-dir",
            str(plugin),
            "--tools",
            "Skill,Read",
            "--allowedTools",
            "Skill(safeword:*)",
            "Read",
            tool,
            "--max-budget-usd",
            "0.65",
        ]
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
                await asyncio.wait_for(proc.communicate(text.encode()), limit)
            finally:
                if proc.returncode is None:
                    proc.kill()
                    await proc.wait()
    events = [json.loads(x) for x in (out / "raw.jsonl").read_text().splitlines()]
    result = session_result(events)
    init = next(e for e in events if e.get("subtype") == "init")
    parts = [
        p
        for e in events
        for p in e.get("message", {}).get("content", [])
        if isinstance(p, dict)
    ]
    replies = {p["tool_use_id"]: p for p in parts if p["type"] == "tool_result"}
    trace = []
    for p in parts:
        if p["type"] != "tool_use":
            continue
        name = p["name"]
        reply = replies.get(p["id"])
        ok = bool(reply) and not reply.get("is_error")
        arg = p["input"]
        if name == "Skill":
            key = arg.get("skill", "")
            ok = ok and reply.get("content") == "Launching skill: " + key
        elif name == "Read":
            key = (
                "/".join(Path(arg.get("file_path", "")).parts[-2:])
                if arg.get("file_path", "").endswith("/SKILL.md")
                else Path(arg.get("file_path", "")).name
            )
        else:
            key = arg.get("code", "")
        trace.append([name, key, ok])
    path = out / "runs.jsonl"
    runs = (
        [json.loads(x) for x in path.read_text().splitlines()] if path.exists() else []
    )
    row = {
        "case": case,
        "n": n,
        "arm": arm,
        "trace": trace,
        "runs": runs,
        "answer": result.get("result", ""),
        "error": result.get("is_error"),
        "exit": proc.returncode,
        "seconds": time.monotonic() - start,
        "cost": result["total_cost_usd"],
        "denied": len(result.get("permission_denials", [])),
        "skills": sorted(init["skills"]),
        "tools": sorted(init["tools"]),
        "model": init["model"],
        "models": list(result["modelUsage"]),
        "version": init["claude_code_version"],
    }
    (out / "row.json").write_text(json.dumps(row))
    return row


async def control(root):
    row = await collect(
        root,
        "control",
        0,
        "check",
        f"Use Skill to invoke {F}. Read note.txt. Run the lab python tool with print(probe('go')) and return its number only.",
        "Use the lab python tool.",
    )
    print(row["answer"], row["tools"], row["trace"], flush=True)
    assert (
        row["answer"].strip() == "17"
        and row["runs"][0]["seen"] == ["go"]
        and ["Skill", F, True] in row["trace"]
    )


CONTROLS = {
    "parcel": (97655, 1188, "AxA1", 1, 11),
    "meter": (21844, 0, "asbr", 101, 101),
    "queue": (97655, 970, "AB-!A", 21, 23),
    "payout": (15183, 6, "214,4,1", 301, 300),
    "packing": (4199, 0, "12,3,2", 20, 20),
    "transfer": (41811, 11, "150,19,0", 60, 0),
}


def preflight():
    for case, (size, faults, key, a, b) in CONTROLS.items():
        rows = table(case)
        assert len(rows) == size
        assert (
            sum(x != y for k, v in rows.items() for x, y in [expected(case, k, v)])
            == faults
        )
        assert expected(case, key, rows[key]) == (a, b)
        run = execute(rows, f"print(probe({key!r}))")
        assert (
            run["ok"]
            and run["seen"] == [key]
            and run["output"].strip() == str(rows[key])
        ), run
        print("verified", case, flush=True)


def freeze(root):
    copy_plugin(root)
    order = [(c, n, a) for c in TASKS for n in range(3) for a in "ABC"]
    random.Random(241226).shuffle(order)
    frozen = {
        "order": order,
        "files": snapshot(root / "plugin"),
        "model": MODEL,
        "image": subprocess.check_output(
            ["docker", "image", "inspect", IMAGE, "--format", "{{.Id}}"], text=True
        ).strip(),
        "sources": {
            s: digest(HERE / s)
            for s in ["PLAN.md", "cases.py", "runner.py", "study.py", "score.py"]
        },
        "briefs": {c: {a: inputs(c, a) for a in "ABC"} for c in TASKS},
    }
    (root / "freeze.json").write_text(json.dumps(frozen, sort_keys=True))
    return frozen


async def main(root):
    preflight()
    frozen = freeze(root)
    await control(root)
    sem = asyncio.Semaphore(4)

    async def one(c, n, a):
        async with sem:
            row = await collect(root, c, n, a, *frozen["briefs"][c][a])
            print("done", c, n, a, len(row["runs"]), row["error"], flush=True)

    results = await asyncio.gather(
        *(one(*key) for key in frozen["order"]), return_exceptions=True
    )
    assert snapshot(root / "plugin") == frozen["files"]
    for key, error in zip(frozen["order"], results):
        if error:
            print(key, repr(error))
    if any(results):
        raise RuntimeError("Inspect incomplete trials")


if __name__ == "__main__":
    asyncio.run(main(Path(sys.argv[1]).resolve()))
