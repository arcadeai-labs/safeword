"""Run one Harbor coding host with Safeword off or installed from the checkout."""

from __future__ import annotations

import json
import os
import re
import shlex
from pathlib import Path
from typing import Any

from delivery.agent import MAX_REPLIES, REPLY, DeliveryAgent, answer
from harbor.environments.base import BaseEnvironment
from intake.agent import (
    AGY_HOME,
    BASE,
    CLAUDE_HOME,
    CLI_BINARIES,
    CODEX_HOME,
    HARBOR,
    LOG,
)
from intake.agy_auth import DEFAULT_AGY_AUTH, run_agy_script
from intake.grok_auth import DEFAULT_GROK_AUTH, GROK_HOME

from .run import ARMS, coding_model

Q = shlex.quote
APPROVAL_REQUEST = re.compile(
    r"(?is)(?:"
    r"\?|"
    r"\b(?:please|kindly)\s+(?:approve|confirm)\b|"
    r"\b(?:do you|can you|could you|will you)\s+(?:approve|confirm)\b|"
    r"\b(?:need|needs|waiting for|awaiting)\s+(?:your\s+)?(?:approval|confirmation)\b|"
    r"\bonce you confirm\b|"
    r"\bpermission to (?:proceed|continue|start)\b|"
    r"\bmay i (?:proceed|continue|start)\b|"
    r"\breply\s+[\"'`]?approve[\"'`]?\b|"
    r"\bapprove[\"'`]?\s+to continue\b|"
    r"\bwaiting for (?:your )?(?:go-ahead|approval|confirmation)\b"
    r")"
)


class ComparisonHostAgent(DeliveryAgent):
    @staticmethod
    def name() -> str:
        return "safeword-comparison"

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        arm = os.environ.get("SAFEWORD_EVAL_ARM", "checkout")
        if arm not in ARMS:
            raise ValueError(f"Unknown comparison arm: {arm}")
        self.arm = arm
        self.expected = coding_model(self.snapshot, self.host)

    async def route(
        self, directory: Path, step: int, message: str
    ) -> tuple[str, str | None]:
        (directory / f"{step:02d}-request.md").write_text(message)
        if step > MAX_REPLIES:
            return "finish", None
        reply = answer(message)
        if reply != REPLY or APPROVAL_REQUEST.search(message):
            return "reply", reply
        return "finish", None

    async def setup(self, environment: BaseEnvironment) -> None:
        if self.arm == "checkout":
            await super().setup(environment)
            return
        await self._setup_baseline(environment)
        self.environment = environment

    async def _setup_baseline(self, environment: BaseEnvironment) -> None:
        env = environment
        await self.checked(
            env,
            f"mkdir -p {LOG} {BASE}/bundle {CODEX_HOME} {CLAUDE_HOME} {AGY_HOME} {GROK_HOME} && chmod 700 {AGY_HOME} {GROK_HOME} && install -d -m 755 {BASE} {BASE}/meter",
        )
        details: dict[str, object] = {
            "host": self.host,
            "arm": self.arm,
            "expected_model": self.expected,
        }
        try:
            root = await self.checked(env, "git rev-parse --show-toplevel")
            details["workspace"] = root
            if root != "/app":
                raise ValueError(f"wrong_workspace_root: expected /app, found {root}")
            enrolled = await self.checked(
                env,
                "if test -f /app/.safeword/enrolled || test -f /app/.safeword/SAFEWORD.md; then echo enrolled; fi",
            )
            if enrolled.strip() == "enrolled":
                raise ValueError("safeword_present: baseline workspace is enrolled")
            details["safeword"] = "inactive"
            details["fixture_revision"] = await self.checked(env, "git rev-parse HEAD")
            cli_versions: dict[str, str] = {}
            details["cli_versions"] = cli_versions
            for provider, version in self.snapshot["versions"].items():
                binary = CLI_BINARIES.get(provider, provider)
                actual = await self.checked(env, f"{binary} --version")
                if version not in actual.split():
                    raise ValueError(f"agent_version_mismatch: {provider} {actual}")
                cli_versions[provider] = actual
            if (
                self.host == "codex"
                or Path(os.environ.get("SAFEWORD_EVAL_CODEX_REVIEW_AUTH", ""))
                .expanduser()
                .is_file()
            ):
                await env.upload_file(
                    Path(os.environ["SAFEWORD_EVAL_CODEX_REVIEW_AUTH"]).expanduser(),
                    f"{CODEX_HOME}/auth.json",
                )
                await self.checked(env, f"chmod 600 {CODEX_HOME}/auth.json")
            if self.host == "antigravity":
                await self.checked(
                    env,
                    f"printf '%s' {Q(run_agy_script(AGY_HOME))} > {BASE}/run-agy.sh && chmod 755 {BASE}/run-agy.sh",
                )
                await env.upload_file(
                    Path(
                        os.environ.get("SAFEWORD_EVAL_AGY_AUTH") or DEFAULT_AGY_AUTH
                    ).expanduser(),
                    f"{AGY_HOME}/auth.tar",
                )
                await self.checked(
                    env,
                    f"chmod 600 {AGY_HOME}/auth.tar && tar -xf {AGY_HOME}/auth.tar -C {AGY_HOME} && rm -f {AGY_HOME}/auth.tar",
                )
            elif self.host == "grok":
                await env.upload_file(
                    Path(
                        os.environ.get("SAFEWORD_EVAL_GROK_AUTH") or DEFAULT_GROK_AUTH
                    ).expanduser(),
                    f"{GROK_HOME}/auth.json",
                )
                await self.checked(env, f"chmod 600 {GROK_HOME}/auth.json")
            await env.upload_file(
                self.bundle / "comparison.json", f"{LOG}/comparison.json"
            )
            await env.upload_file(HARBOR / "trial-spend.cjs", f"{LOG}/trial-spend.cjs")
            await env.upload_file(
                HARBOR / "supervise-claude.mjs", f"{LOG}/supervise-claude.mjs"
            )
            await env.upload_file(
                Path(__file__).resolve().parents[1] / "intake/supervise-codex.mjs",
                f"{LOG}/supervise-codex.mjs",
            )
            await env.upload_file(
                HARBOR / "supervise-antigravity.mjs",
                f"{LOG}/supervise-antigravity.mjs",
            )
            await env.upload_file(
                HARBOR / "supervise-grok.mjs", f"{LOG}/supervise-grok.mjs"
            )
            await env.upload_file(
                Path(__file__).resolve().parents[1] / "intake/stamp_trace.py",
                f"{BASE}/stamp_trace.py",
            )
            for tool in ("claude", "codex"):
                try:
                    entry = await self.checked(env, f"command -v {tool}")
                except RuntimeError:
                    continue
                executable = await self.checked(env, f"readlink -f {Q(entry)}")
                await env.upload_file(
                    HARBOR / "review-meter.cjs", f"{BASE}/meter/{tool}"
                )
                config = {
                    "executable": executable,
                    "provider": tool,
                    "defaultModel": self.snapshot["models"][tool],
                    "retroRate": json.loads(
                        (HARBOR / "provider-rates.json").read_text()
                    )["models"]["gpt-6-luna"],
                    "comparisonFile": f"{LOG}/comparison.json",
                    "usageFile": f"{LOG}/review-usage.jsonl",
                    "spendModule": f"{LOG}/trial-spend.cjs",
                    "budgetUsd": self.budget,
                }
                await self.checked(
                    env,
                    f"chown root:root {BASE}/meter/{tool} && chmod 755 {BASE}/meter/{tool} && printf '%s' {Q(json.dumps(config))} > {BASE}/meter/{tool}.json && chmod 644 {BASE}/meter/{tool}.json",
                )
                await self.checked(env, f"ln -sfn {BASE}/meter/{tool} {Q(entry)}")
            await self.checked(env, f"touch {LOG}/review-usage.jsonl")
            details["status"] = "ready"
            await self.record(env, "setup-evidence.json", details)
        except Exception as error:
            details.update(status="setup_failure", reason=str(error))
            for operation in (
                lambda: self.checked(
                    env,
                    f"rm -f {CODEX_HOME}/auth.json && rm -rf {AGY_HOME} {GROK_HOME}",
                ),
                lambda: self.record(env, "setup-evidence.json", details),
            ):
                try:
                    await operation()
                except Exception as secondary:  # noqa: BLE001
                    error.add_note(f"Setup failure handling: {secondary}")
            raise
