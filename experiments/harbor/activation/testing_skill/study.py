"""Run Experiment 2: preflight calibration, unprompted activation probe, and 48 paired sessions."""

import asyncio
import json
import os
import random
import shutil
import sys
import tempfile
import time
from pathlib import Path

from formal_bench.agent import MODEL
from formal_bench.prepare import sha
from reconcile_bench.agent import SCHEMA as SAFEWORD_SCHEMA
from reconcile_bench.cases import REV

from activation.run import copy_plugin, digest, snapshot
from activation.testing_skill.cases import (
    ACTIVATION_PROBE_CASES,
    ARMS,
    REPEATS,
    TASKS,
    formatted_guide,
    prompt_for,
    skill_text,
    uses_source,
)
from activation.testing_skill.engine import (
    build_safeword_engine,
    calibrate_contracts,
    grade_suite,
)

HERE = Path(__file__).resolve().parent

CONTRACT_SCHEMA = {
    "type": "object",
    "properties": {
        "tests": {
            "type": "array",
            "items": {"type": "string"},
            "minItems": 1,
            "maxItems": 4,
        }
    },
    "required": ["tests"],
    "additionalProperties": False,
}

ALLOWED_SOURCE_READS = {"reconcile.ts", "schema.ts", "configured-paths.ts"}


def clean_env() -> dict[str, str]:
    return {
        k: v
        for k, v in os.environ.items()
        if k
        not in {
            "CLAUDECODE",
            "CLAUDE_SESSION_ID",
            "CODEX_THREAD_ID",
            "PYTHONPATH",
            "SCOPE_WORKSPACE",
            "JOB",
        }
    }


def extract_session(events: list[dict]) -> tuple[dict, dict, list[list], list[str]]:
    inits = [e for e in events if e.get("subtype") == "init"]
    if not inits:
        raise RuntimeError("Missing init event in CLI output")
    init = inits[0]
    results = [e for e in events if e.get("type") == "result"]
    if len(results) != 1:
        raise RuntimeError(f"Expected 1 CLI result event, got {len(results)}")
    result = results[0]

    calls = []
    tool_results = {}
    for e in events:
        for part in e.get("message", {}).get("content", []):
            if not isinstance(part, dict):
                continue
            if e.get("type") == "assistant" and part.get("type") == "tool_use":
                calls.append(part)
            elif e.get("type") == "user" and part.get("type") == "tool_result":
                tool_results[part["tool_use_id"]] = part

    trace = []
    reads = []
    for call in calls:
        reply = tool_results.get(call["id"], {})
        ok = bool(reply) and not reply.get("is_error")
        tool = call["name"]
        inp = call.get("input") or {}
        if tool == "Skill":
            name = inp.get("skill", "")
            content = reply.get("content", "")
            ok = (
                ok
                and isinstance(content, str)
                and content.startswith("Launching skill:")
            )
            trace.append([tool, name, ok])
        elif tool == "Read":
            fp = Path(inp.get("file_path", ""))
            name = "/".join(fp.parts[-2:]) if fp.name == "SKILL.md" else fp.name
            reads.append(name)
            trace.append([tool, name, ok])
        else:
            trace.append([tool, str(inp), ok])
    return init, result, trace, reads


async def run_author_session(
    root: Path,
    workspace: Path,
    case: str,
    n: int,
    arm: str,
    text: str,
    *,
    plugin_probe: bool = False,
) -> dict:
    label = f"probe-{case}-{n}" if plugin_probe else f"{case}-{n}-{arm}"
    out = root / "sessions" / label
    if (out / "row.json").is_file():
        saved = json.loads((out / "row.json").read_text())
        assert saved["prompt"] == sha(text)
        return saved
    out.mkdir(parents=True)
    (out / "instruction.md").write_text(text)

    with_source = uses_source(case)
    schema = SAFEWORD_SCHEMA if with_source else CONTRACT_SCHEMA
    start = time.monotonic()

    with tempfile.TemporaryDirectory() as tmp:
        cwd = Path(tmp)
        if with_source:
            shutil.copytree(workspace, cwd, dirs_exist_ok=True)
            source_hint = "Read only the three snapshot files in the working directory."
        else:
            source_hint = "Use only the supplied contract."

        if plugin_probe:
            plugin_copy = cwd / "plugin"
            shutil.copytree(root / "plugin", plugin_copy)
            tool_flags = [
                "--plugin-dir",
                str(plugin_copy),
                "--tools",
                "Skill,Read" if with_source else "Skill",
                "--allowedTools",
                *(
                    ["Skill(safeword:*)", "Read"]
                    if with_source
                    else ["Skill(safeword:*)"]
                ),
            ]
        else:
            tool_flags = [
                "--disable-slash-commands",
                *(
                    ["--tools", "Read", "--allowedTools", "Read"]
                    if with_source
                    else ["--tools", ""]
                ),
            ]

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
            *tool_flags,
            "--system-prompt",
            f"You are a software engineer designing regression tests. {source_hint} Return a concise structured response.",
            "--max-budget-usd",
            "0.45",
            "--json-schema",
            json.dumps(schema),
        ]

        proc = await asyncio.create_subprocess_exec(
            *cmd, cwd=cwd, env=clean_env(), stdin=-1, stdout=-1, stderr=-1
        )
        try:
            stdout, stderr = await asyncio.wait_for(
                proc.communicate(text.encode()), timeout=185
            )
        finally:
            if proc.returncode is None:
                proc.kill()
                await proc.wait()

    (out / "raw.jsonl").write_bytes(stdout)
    (out / "stderr.log").write_bytes(stderr)
    events = [json.loads(line) for line in stdout.splitlines()]
    init, result, trace, reads = extract_session(events)

    if (
        proc.returncode != 0
        or result.get("is_error")
        or not set(result.get("modelUsage", {})) <= {MODEL}
        or result.get("permission_denials")
    ):
        raise RuntimeError(f"Session {label} failed; inspect {out}")

    if not plugin_probe:
        allowed = ALLOWED_SOURCE_READS if with_source else set()
        assert set(reads) <= allowed, (label, reads)

    usage = result.get("usage") or {}
    row = {
        "case": case,
        "repeat": n,
        "arm": arm,
        "plugin_probe": plugin_probe,
        "prompt": sha(text),
        "model": init["model"],
        "models": sorted(result.get("modelUsage", {})),
        "version": init["claude_code_version"],
        "skills": sorted(
            s for s in init.get("skills", []) if s.startswith("safeword:")
        ),
        "trace": trace,
        "reads": reads,
        "answer": result["structured_output"],
        "seconds": time.monotonic() - start,
        "cost": result["total_cost_usd"],
        "usage": {
            "num_turns": result.get("num_turns", 0),
            "input_tokens": usage.get("input_tokens", 0),
            "cache_creation_input_tokens": usage.get("cache_creation_input_tokens", 0),
            "cache_read_input_tokens": usage.get("cache_read_input_tokens", 0),
            "output_tokens": usage.get("output_tokens", 0),
        },
    }
    (out / "row.json").write_text(json.dumps(row))
    return row


def workspace_snapshot(workspace: Path) -> dict[str, str]:
    return {p.name: sha(p.read_text()) for p in sorted(workspace.iterdir())}


def freeze(root: Path) -> dict:
    rng = random.Random(202612252)
    order = []
    for n in range(REPEATS):
        block = [[case, n, arm] for case in TASKS for arm in ARMS]
        rng.shuffle(block)
        order.extend(block)

    sources = [
        "PLAN.md",
        "cases.py",
        "engine.py",
        "study.py",
        "report.py",
    ]
    frozen = {
        "revision": REV,
        "model": MODEL,
        "repeats": REPEATS,
        "order": order,
        "probe_cases": list(ACTIVATION_PROBE_CASES),
        "plugin": snapshot(root / "plugin"),
        "workspace": workspace_snapshot(root / "workspace"),
        "sources": {name: digest(HERE / name) for name in sources},
        "skills": {arm: sha(skill_text(arm)) for arm in ARMS},
        "guides": {arm: sha(formatted_guide(arm)) for arm in ARMS},
        "prompts": {
            case: {
                **{arm: sha(prompt_for(case, arm)) for arm in ARMS},
                "probe": sha(prompt_for(case, None)),
            }
            for case in TASKS
        },
    }
    (root / "freeze.json").write_text(json.dumps(frozen, sort_keys=True, indent=2))
    return frozen


async def main(root: Path):
    copy_plugin(root)
    calibrate_contracts()
    engine = build_safeword_engine(root)
    frozen = freeze(root)
    workspace = root / "workspace"
    print(
        "Preflight OK — calibrated 4 black-box contracts and Safeword bundles.",
        flush=True,
    )

    sem = asyncio.Semaphore(5)

    async def run_probe(idx: int, case: str):
        async with sem:
            row = await run_author_session(
                root,
                workspace,
                case,
                idx,
                "probe",
                prompt_for(case, None),
                plugin_probe=True,
            )
            row["evidence"] = grade_suite(engine, case, row["answer"]["tests"])
            print(
                "probe",
                case,
                "skills_called",
                [name for t, name, ok in row["trace"] if t == "Skill" and ok],
                flush=True,
            )
            return row

    probes = await asyncio.gather(
        *(run_probe(i, c) for i, c in enumerate(ACTIVATION_PROBE_CASES))
    )
    (root / "probes.json").write_text(json.dumps(probes, sort_keys=True))

    async def run_one(case: str, n: int, arm: str):
        async with sem:
            row = await run_author_session(
                root,
                workspace,
                case,
                n,
                arm,
                prompt_for(case, arm),
                plugin_probe=False,
            )
            row["evidence"] = grade_suite(engine, case, row["answer"]["tests"])
            print(
                "done",
                case,
                n,
                arm,
                f"tests={len(row['answer']['tests'])}",
                f"s={row['seconds']:.1f}",
                flush=True,
            )
            return row

    outcomes = await asyncio.gather(
        *(run_one(*item) for item in frozen["order"]),
        return_exceptions=True,
    )
    assert snapshot(root / "plugin") == frozen["plugin"]
    assert workspace_snapshot(workspace) == frozen["workspace"]
    errors = [
        (item, err)
        for item, err in zip(frozen["order"], outcomes)
        if isinstance(err, BaseException)
    ]
    for item, err in errors:
        print("ERROR", item, repr(err), flush=True)
    if errors:
        raise RuntimeError(
            f"{len(errors)} sessions failed; inspect {root / 'sessions'}"
        )
    (root / "rows.json").write_text(json.dumps(outcomes, sort_keys=True))
    print("All 48 paired sessions and 3 probes complete.", flush=True)


if __name__ == "__main__":
    asyncio.run(main(Path(sys.argv[1]).resolve()))
