"""External one-turn checker author. Generated Python runs only in the offline verifier."""

import asyncio
import json
import os
import tempfile
import time

from harbor.agents.base import BaseAgent

SCHEMA = {
    "type": "object",
    "properties": {"code": {"type": "string"}},
    "required": ["code"],
    "additionalProperties": False,
}
MODEL = "claude-sonnet-5-5"


class Author(BaseAgent):
    @staticmethod
    def name():
        return "checker-author"

    def version(self):
        return "1"

    async def setup(self, environment):
        pass

    async def run(self, instruction, environment, context):
        env = {
            k: v
            for k, v in os.environ.items()
            if k
            not in ("CLAUDECODE", "CLAUDE_SESSION_ID", "CODEX_THREAD_ID", "PYTHONPATH")
        }
        start = time.monotonic()
        with tempfile.TemporaryDirectory() as tmp:
            cmd = [
                "claude",
                "-p",
                "--model",
                MODEL,
                "--effort",
                "medium",
                "--output-format",
                "json",
                "--no-session-persistence",
                "--disable-slash-commands",
                "--setting-sources",
                "",
                "--strict-mcp-config",
                "--tools",
                "",
                "--system-prompt",
                "You are a software engineer delivering a runnable checker. Return only the requested code.",
                "--max-budget-usd",
                "0.35",
                "--json-schema",
                json.dumps(SCHEMA),
            ]
            proc = await asyncio.create_subprocess_exec(
                *cmd, cwd=tmp, env=env, stdin=-1, stdout=-1, stderr=-1
            )
            try:
                stdout, stderr = await asyncio.wait_for(
                    proc.communicate(instruction.encode()), timeout=150
                )
            finally:
                if proc.returncode is None:
                    proc.kill()
                    await proc.wait()
        (self.logs_dir / "raw.json").write_bytes(stdout)
        (self.logs_dir / "cli.log").write_bytes(stderr)
        result = json.loads(stdout)
        if (
            proc.returncode
            or result.get("is_error")
            or MODEL not in result.get("modelUsage", {})
        ):
            raise RuntimeError(
                "Author failed or wrong model. Inspect local trial evidence."
            )
        code = result["structured_output"]["code"]
        path = self.logs_dir / "audit.py"
        path.write_text(code)
        context.cost_usd = result["total_cost_usd"]
        usage = result["usage"]
        context.n_cache_tokens = usage.get("cache_read_input_tokens", 0)
        context.n_input_tokens = (
            usage["input_tokens"]
            + context.n_cache_tokens
            + usage.get("cache_creation_input_tokens", 0)
        )
        context.n_output_tokens = usage["output_tokens"]
        timing = {
            "seconds": time.monotonic() - start,
            "cost": context.cost_usd,
            "input": context.n_input_tokens,
            "output": context.n_output_tokens,
            "lines": sum(bool(x.strip()) for x in code.splitlines()),
        }
        (self.logs_dir / "meter.json").write_text(json.dumps(timing))
        await environment.upload_file(path, "/app/audit.py")
