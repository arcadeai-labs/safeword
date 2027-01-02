"""Harbor author with access to a temporary copy of selected public repository files."""

import asyncio
import json
import os
import shutil
import tempfile
import time
from pathlib import Path

from formal_bench.agent import MODEL
from harbor.agents.base import BaseAgent

FIELDS = {
    "method": {
        "type": "string",
        "enum": ["examples", "decision-table", "state-model", "proof"],
    },
    "tests": {
        "type": "array",
        "items": {"type": "string"},
        "minItems": 1,
        "maxItems": 6,
    },
    "scope": {"type": "string", "enum": ["examples-only", "all-histories"]},
    "limits": {"type": "string"},
}
SCHEMA = {
    "type": "object",
    "properties": FIELDS,
    "required": list(FIELDS),
    "additionalProperties": False,
}


def session_result(events):
    # Claude Code can emit system/task_summary records after its final answer.
    results = [event for event in events if event.get("type") == "result"]
    if len(results) != 1:
        raise RuntimeError(f"Expected one CLI result, received {len(results)}")
    return results[0]


class Author(BaseAgent):
    use_snapshot = True
    schema = SCHEMA

    @staticmethod
    def name():
        return "scope-author"

    def version(self):
        return "1"

    async def setup(self, environment):
        pass

    async def run(self, instruction, environment, context):
        env = {
            k: v
            for k, v in os.environ.items()
            if k
            not in (
                "CLAUDECODE",
                "CLAUDE_SESSION_ID",
                "CODEX_THREAD_ID",
                "PYTHONPATH",
                "SCOPE_WORKSPACE",
                "JOB",
            )
        }
        start = time.monotonic()
        with tempfile.TemporaryDirectory() as tmp:
            tools = ["--tools", ""]
            source = "Use only the supplied contract."
            if self.use_snapshot:
                shutil.copytree(os.environ["SCOPE_WORKSPACE"], tmp, dirs_exist_ok=True)
                tools = ["--tools", "Read", "--allowedTools", "Read"]
                source = "Read only the three snapshot files in the working directory."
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
                "--disable-slash-commands",
                "--setting-sources",
                "",
                "--strict-mcp-config",
                *tools,
                "--system-prompt",
                f"You are a software engineer designing regression tests. {source} Return a concise structured response.",
                "--max-budget-usd",
                "0.45",
                "--json-schema",
                json.dumps(self.schema),
            ]
            proc = await asyncio.create_subprocess_exec(
                *cmd, cwd=tmp, env=env, stdin=-1, stdout=-1, stderr=-1
            )
            try:
                stdout, stderr = await asyncio.wait_for(
                    proc.communicate(instruction.encode()), timeout=155
                )
            finally:
                if proc.returncode is None:
                    proc.kill()
                    await proc.wait()
        (self.logs_dir / "raw.jsonl").write_bytes(stdout)
        (self.logs_dir / "cli.log").write_bytes(stderr)
        events = [json.loads(x) for x in stdout.splitlines()]
        result = session_result(events)
        if (
            proc.returncode
            or result.get("is_error")
            or list(result.get("modelUsage", {})) != [MODEL]
            or result.get("permission_denials")
        ):
            raise RuntimeError("Inspect session evidence")
        reads = [
            Path(t["input"]["file_path"]).name
            for e in events
            if e["type"] == "assistant"
            for t in e["message"]["content"]
            if t["type"] == "tool_use" and t["name"] == "Read"
        ]
        allowed = (
            {"reconcile.ts", "schema.ts", "configured-paths.ts"}
            if self.use_snapshot
            else set()
        )
        assert set(reads) <= allowed
        path = self.logs_dir / "answer.json"
        path.write_text(json.dumps(result["structured_output"]))
        context.cost_usd = result["total_cost_usd"]
        usage = result["usage"]
        context.n_cache_tokens = usage.get("cache_read_input_tokens", 0)
        context.n_input_tokens = (
            usage["input_tokens"]
            + context.n_cache_tokens
            + usage.get("cache_creation_input_tokens", 0)
        )
        context.n_output_tokens = usage["output_tokens"]
        meter = {
            "seconds": time.monotonic() - start,
            "cost": context.cost_usd,
            "input": context.n_input_tokens,
            "output": context.n_output_tokens,
            "reads": reads,
        }
        (self.logs_dir / "meter.json").write_text(json.dumps(meter))
        await environment.upload_file(path, "/app/answer.json")
