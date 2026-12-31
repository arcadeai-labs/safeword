import json
import os
import shlex
import tomllib
from pathlib import Path
from typing import Any

from harbor.agents.base import BaseAgent
from harbor.environments.base import BaseEnvironment
from harbor.models.agent.context import AgentContext
from human_relay import CONTINUE_PROMPT, final_result, request_action, trace_events

from .agy_auth import AGY_HOME, DEFAULT_AGY_AUTH, run_agy_script
from .grok_auth import DEFAULT_GROK_AUTH, GROK_HOME
from .run import ComparisonSnapshot, expected_reviewer, normalize_host

Q = shlex.quote
ROOT = Path(__file__).resolve().parent
HARBOR = ROOT.parent
BASE = "/opt/intake-assessment"
CLAUDE = f"{BASE}/bundle/plugin"
CODEX = f"{BASE}/bundle/packages/cli/codex-plugin"
ANTIGRAVITY = f"{BASE}/bundle/antigravity-plugin"
GROK = f"{BASE}/bundle/grok-plugin"
CODEX_HOME = "/root/intake-codex"
CLAUDE_HOME = "/tmp/intake-claude"
LOG = "/logs/agent"
CLI_BINARIES = {
    "claude": "claude",
    "codex": "codex",
    "antigravity": "agy",
    "grok": "grok",
}


def grok_extension(config: str) -> str:
    plugins = tomllib.loads(config).get("plugins")
    enabled = plugins.get("enabled") if isinstance(plugins, dict) else None
    if isinstance(enabled, list) and "safeword" in enabled:
        # Older revisions installed the extension under its Cursor name.
        for name in ("safeword-grok", "safeword-cursor"):
            if name in enabled:
                return name
    raise RuntimeError("Grok Build did not enable the Safeword profile plugins")


class IntakeAgent(BaseAgent):
    @staticmethod
    def name() -> str:
        return "intake-assessment"

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self.host = normalize_host(os.environ["ASSESS_HOST"])
        self.bundle = Path(os.environ["INTAKE_RUN"])
        self.snapshot: ComparisonSnapshot = json.loads(
            (self.bundle / "comparison.json").read_text()
        )
        self.expected = self.snapshot["models"][self.host]
        self.relay = Path(os.environ["ASSESS_RELAY"])
        self.budget = float(os.environ.get("ASSESS_BUDGET", "3"))
        runtimes = {
            "claude": CLAUDE,
            "codex": CODEX,
            "antigravity": ANTIGRAVITY,
            "grok": GROK,
        }
        self.runtime = f"{runtimes[self.host]}/runtime/cli.js"
        self.reviewer = expected_reviewer(self.host)
        self.agy_conversation: str | None = None
        self.grok_session: str | None = None
        self.env = {
            "CODEX_HOME": CODEX_HOME,
            "CLAUDE_CONFIG_DIR": CLAUDE_HOME,
            "XDG_STATE_HOME": "/root/.local/state",
            "CLAUDE_CODE_OAUTH_TOKEN": os.environ["CLAUDE_CODE_OAUTH_TOKEN"],
            "CLAUDE_FORCE_OAUTH": "1",
            "OPENAI_API_KEY": "",
            "CODEX_API_KEY": "",
            "GEMINI_API_KEY": "",
            "GOOGLE_API_KEY": "",
            "GROK_HOME": GROK_HOME,
            "SAFEWORD_AGENT_RUNTIME": self.host,
            "SAFEWORD_EVAL_LOCAL_MARKETPLACE": "1",
            "ANTHROPIC_API_KEY": "",
            "ANTHROPIC_AUTH_TOKEN": "",
            "SAFEWORD_REVIEW_PRIMARY_MODEL_CODEX": self.snapshot["models"]["codex"],
            "SAFEWORD_REVIEW_ALTERNATE_MODEL_CODEX": self.snapshot["models"]["codex"],
            "SAFEWORD_REVIEW_PRIMARY_MODEL_CLAUDE": self.snapshot["models"]["claude"],
            "SAFEWORD_REVIEW_ALTERNATE_MODEL_CLAUDE": self.snapshot["models"]["claude"],
        }

    def version(self) -> str:
        return self.snapshot["versions"][self.host]

    async def checked(
        self, env: BaseEnvironment, command: str, cwd: str = "/app"
    ) -> str:
        result = await env.exec(command=command, cwd=cwd, env=self.env)
        if result.return_code:
            raise RuntimeError((result.stderr or result.stdout or command).strip())
        return (result.stdout or "").strip()

    async def record(self, env: BaseEnvironment, file: str, content: object) -> None:
        await self.checked(
            env, f"printf '%s\\n' {Q(json.dumps(content))} > {LOG}/{file}"
        )

    async def setup(self, environment: BaseEnvironment) -> None:
        env = environment
        await self.checked(
            env,
            f"mkdir -p {LOG} {BASE}/bundle {CODEX_HOME} {CLAUDE_HOME} {AGY_HOME} {GROK_HOME} && chmod 700 {AGY_HOME} {GROK_HOME} && install -d -m 755 {BASE} {BASE}/meter",
        )
        details: dict[str, object] = {
            "host": self.host,
            "expected_model": self.expected,
        }
        try:
            root = await self.checked(env, "git rev-parse --show-toplevel")
            details["workspace"] = root
            expected_root = "/app"
            if root != expected_root:
                raise ValueError(
                    f"wrong_workspace_root: expected {expected_root}, found {root}"
                )
            details["fixture_revision"] = await self.checked(env, "git rev-parse HEAD")
            await env.upload_file(self.bundle / "bundle.tar", f"{BASE}/bundle.tar")
            await self.checked(env, f"tar -xf {BASE}/bundle.tar -C {BASE}/bundle")
            details["bundle_sha256"] = (
                await self.checked(env, f"sha256sum {BASE}/bundle.tar")
            ).split()[0]
            paths = {
                "claude": [
                    f"{CLAUDE}/skills/bdd/SKILL.md",
                    f"{CLAUDE}/skills/bdd/DISCOVERY.md",
                ],
                "codex": [
                    f"{CODEX}/skills/bdd/SKILL.md",
                    f"{CODEX}/skills/bdd/references/DISCOVERY.md",
                ],
                "antigravity": [
                    f"{ANTIGRAVITY}/skills/bdd/SKILL.md",
                    f"{ANTIGRAVITY}/skills/bdd/references/DISCOVERY.md",
                ],
                "grok": [
                    f"{GROK_HOME}/plugins/safeword/skills/bdd/SKILL.md",
                    "",  # Resolve the enabled extension after installation.
                ],
            }
            skill, guide = paths[self.host]

            async def check_plugin_files() -> None:
                for path in (skill, guide):
                    await self.checked(
                        env,
                        f"test -r {path} || {{ echo 'missing_plugin_reference: {path}' >&2; exit 1; }}",
                    )

            if self.host != "grok":
                await check_plugin_files()
            details["skill"], details["guide"] = skill, guide
            runtime = self.runtime
            details["runtime_sha256"] = (
                await self.checked(env, f"sha256sum {runtime}")
            ).split()[0]
            details["safeword_version"] = await self.checked(
                env, f"bun {runtime} --version"
            )
            cli_versions: dict[str, str] = {}
            details["cli_versions"] = cli_versions
            for provider, version in self.snapshot["versions"].items():
                binary = CLI_BINARIES.get(provider, provider)
                actual = await self.checked(env, f"{binary} --version")
                if version not in actual.split():
                    raise ValueError(f"agent_version_mismatch: {provider} {actual}")
                cli_versions[provider] = actual
            await env.upload_file(
                Path(os.environ["SAFEWORD_EVAL_CODEX_REVIEW_AUTH"]).expanduser(),
                f"{CODEX_HOME}/auth.json",
            )
            await self.checked(env, f"chmod 600 {CODEX_HOME}/auth.json")
            login = await self.checked(env, "codex login status 2>&1")
            if "logged in using chatgpt" not in login.lower():
                raise RuntimeError("Expected native Codex account login")
            details["codex_auth"] = "ChatGPT"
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
                await self.checked(env, f"{BASE}/run-agy.sh login --status 2>&1")
                details["antigravity_auth"] = "GoogleOAuth"
                await self.checked(
                    env,
                    f"HOME={AGY_HOME} SAFEWORD_NO_AUTO_UPGRADE=1 bun {runtime} install --agents=antigravity --no-input --offline",
                )
                installed_plugin = f"{AGY_HOME}/.gemini/config/plugins/safeword"
                await self.checked(
                    env,
                    f"{BASE}/run-agy.sh plugin validate {Q(installed_plugin)} --strict --json",
                )
                inventory = json.loads(
                    await self.checked(env, f"{BASE}/run-agy.sh plugin list --json")
                )
                if not any(
                    row.get("name") == "safeword" and row.get("enabled") is True
                    for row in inventory
                ):
                    raise RuntimeError(
                        "Antigravity did not discover an enabled Safeword plugin"
                    )
            elif self.host == "grok":
                await env.upload_file(
                    Path(
                        os.environ.get("SAFEWORD_EVAL_GROK_AUTH") or DEFAULT_GROK_AUTH
                    ).expanduser(),
                    f"{GROK_HOME}/auth.json",
                )
                await self.checked(env, f"chmod 600 {GROK_HOME}/auth.json")
                await self.checked(
                    env,
                    f"GROK_HOME={GROK_HOME} SAFEWORD_NO_AUTO_UPGRADE=1 bun {runtime} install --agents=grok-build --no-input --offline",
                )
                extension = grok_extension(
                    await self.checked(env, f"cat {GROK_HOME}/config.toml")
                )
                guide = f"{GROK_HOME}/plugins/{extension}/.cursor-plugin/plugin.json"
                details["guide"] = guide
                await check_plugin_files()
            else:
                await self.checked(
                    env, f"bun {runtime} install --agents none --no-input --offline"
                )
                if self.host == "claude":
                    await self.checked(
                        env,
                        f"claude plugin marketplace add {BASE}/bundle --scope project && claude plugin install safeword@safeword --scope project",
                    )
                else:
                    await self.checked(
                        env,
                        f"codex plugin marketplace add {BASE}/bundle && codex plugin add safeword@safeword",
                    )
                await self.checked(
                    env,
                    f'node -e \'const fs=require("node:fs"),p="/app/.safeword/config.json",c=JSON.parse(fs.readFileSync(p,"utf8"));c.installAgents={json.dumps(self.host)};fs.writeFileSync(p,JSON.stringify(c,null,2)+"\\n");\'',
                )
            await env.upload_file(
                self.bundle / "comparison.json", f"{LOG}/comparison.json"
            )
            await env.upload_file(HARBOR / "trial-spend.cjs", f"{LOG}/trial-spend.cjs")
            await env.upload_file(
                HARBOR / "supervise-claude.mjs", f"{LOG}/supervise-claude.mjs"
            )
            await env.upload_file(
                ROOT / "supervise-codex.mjs", f"{LOG}/supervise-codex.mjs"
            )
            await env.upload_file(
                HARBOR / "supervise-antigravity.mjs",
                f"{LOG}/supervise-antigravity.mjs",
            )
            await env.upload_file(
                HARBOR / "supervise-grok.mjs", f"{LOG}/supervise-grok.mjs"
            )
            await env.upload_file(ROOT / "stamp_trace.py", f"{BASE}/stamp_trace.py")
            await env.upload_file(
                HARBOR / "intake_cutoff.py", f"{BASE}/stop_at_intake.py"
            )
            await self.checked(
                env,
                f"mkdir -p /app/node_modules/.bin && rm -f /app/node_modules/.bin/safeword && printf '#!/bin/sh\\nexec bun {runtime} \"$@\"\\n' > /app/node_modules/.bin/safeword && chmod 755 /app/node_modules/.bin/safeword",
            )
            provider = self.reviewer
            for tool in ("claude", "codex"):
                entry = await self.checked(env, f"command -v {tool}")
                executable = await self.checked(env, f"readlink -f {Q(entry)}")
                if executable == entry:
                    raise RuntimeError(f"Expected an npm executable symlink for {tool}")
                await env.upload_file(
                    HARBOR / "review-meter.cjs", f"{BASE}/meter/{tool}"
                )
                config = {
                    "executable": executable,
                    "provider": tool,
                    "defaultModel": self.snapshot["models"][tool],
                    # Older frozen handoffs predate the separately priced retro worker.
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
            details["qa_tools"] = {
                name: await self.checked(env, f"./node_modules/.bin/{name} --version")
                for name in ("cucumber-js", "eslint")
            }
            details["reviewer"] = provider
            details["reviewer_model"] = self.snapshot["models"][provider]
            details["status"] = "ready"
            await self.record(env, "setup-evidence.json", details)
        except BaseException as error:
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
                except Exception as secondary:  # noqa: BLE001 — preserve the original setup failure
                    error.add_note(f"Setup failure handling: {secondary}")
            raise

    def author_invocation(self, instruction: str, output: str, step: int) -> str:
        prefix = f'env PATH="{BASE}/meter:/app/node_modules/.bin:$PATH" '
        if self.host == "claude":
            tools = f"Read(/{CLAUDE}/**),Skill(safeword:*),Bash"
            resume = "--continue " if step > 1 else ""
            command = (
                f"{prefix}claude {resume}-p --model {Q(self.expected)} "
                f"--verbose --output-format=stream-json --include-hook-events --strict-mcp-config "
                f"--permission-mode acceptEdits --allowedTools {Q(tools)} "
                f"--disallowedTools {Q('Bash(gh *),Bash(git push *)')} "
                f"--max-budget-usd {self.budget} -- {Q(instruction)}"
            )
            supervisor = f"node {LOG}/supervise-claude.mjs"
            args = f"60 {LOG}/comparison.json {self.budget} {Q(self.expected)}"
        elif self.host == "antigravity":
            resume = (
                f"--conversation {Q(self.agy_conversation)} "
                if step > 1 and self.agy_conversation
                else ("--continue " if step > 1 else "")
            )
            command = (
                f"{prefix}{BASE}/run-agy.sh --no-server --dangerously-skip-permissions "
                f"--output-format stream-json --model {Q(self.expected)} "
                f"{resume}--print {Q(instruction)}"
            )
            supervisor = f"node {LOG}/supervise-antigravity.mjs"
            args = f"60 {LOG}/comparison.json {self.budget} {Q(self.expected)}"
        elif self.host == "grok":
            resume = ""
            if step > 1:
                if not self.grok_session:
                    raise RuntimeError(
                        "Cannot resume Grok Build without its session ID"
                    )
                resume = f"--resume {Q(self.grok_session)} "
            command = (
                f"{prefix}grok --no-auto-update --always-approve --disable-web-search "
                f"--model {Q(self.expected)} --output-format streaming-messages-json "
                f"{resume}-p {Q(instruction)}"
            )
            supervisor = f"node {LOG}/supervise-grok.mjs"
            args = f"60 {LOG}/comparison.json {self.budget} {Q(self.expected)}"
        else:
            resume = " resume --last" if step > 1 else ""
            command = (
                f"{prefix}codex -a never -c sandbox_mode=danger-full-access exec{resume} "
                f"--trust --dangerously-bypass-hook-trust -c web_search=disabled "
                f"--model {Q(self.expected)} --json -- {Q(instruction)}"
            )
            supervisor = f"node {LOG}/supervise-codex.mjs"
            args = f"{LOG}/comparison.json {self.budget} {CODEX_HOME}"
        command += f" 2>&1 | python3 -u {BASE}/stamp_trace.py {output}"
        return f"{supervisor} {Q(command)} {args}"

    def author_command(self, instruction: str, output: str, step: int) -> str:
        invocation = self.author_invocation(instruction, output, step)
        runtime = self.runtime
        reviewer = self.reviewer
        return (
            f"python3 {BASE}/stop_at_intake.py {runtime} {self.host} {reviewer} "
            f"{Q(self.snapshot['models'][reviewer])} {invocation}"
        )

    route = staticmethod(request_action)

    async def run(
        self, instruction: str, environment: BaseEnvironment, context: AgentContext
    ) -> None:
        env = environment
        step = 1
        primary_error = None
        try:
            self.relay.mkdir(parents=True, exist_ok=True)
            await self.checked(
                env,
                f"git status --porcelain --untracked-files=all > {LOG}/initial-worktree-status.txt",
            )
            while True:
                output = f"{LOG}/{step:02}-{self.host}.jsonl"
                invocation = self.author_command(instruction, output, step)
                run = await env.exec(command=invocation, cwd="/app", env=self.env)
                host_log = self.relay / Path(output).name
                try:
                    await env.download_file(output, host_log)
                except Exception as download_error:
                    detail = (run.stderr or run.stdout or "").strip()
                    if detail:
                        download_error.add_note(f"Author command output: {detail}")
                    raise
                await self.checked(
                    env,
                    f"""find .project/tickets -name ticket.md -exec grep -m1 -H '^phase:' {{}} + >> {LOG}/ticket-phases.txt || true""",
                )
                spent = await env.exec(
                    command=f"test -f {LOG}/budget-stop.json || test -f {LOG}/intake-stop.json",
                    cwd="/app",
                )
                if spent.return_code == 0:
                    return
                if self.host == "claude":
                    message = final_result(host_log).get("result")
                elif self.host == "antigravity":
                    agy_results = [
                        entry.get("result") or {}
                        for _, entry in trace_events(host_log)
                        if entry.get("event") == "result"
                    ]
                    latest = agy_results[-1] if agy_results else {}
                    if latest.get("conversation_id"):
                        self.agy_conversation = latest["conversation_id"]
                    if latest.get("status") and latest.get("status") != "SUCCESS":
                        raise RuntimeError(
                            f"Antigravity invocation failed ({latest.get('status')}); see trial trace"
                        )
                    message = latest.get("response")
                elif self.host == "grok":
                    latest = final_result(host_log)
                    if latest.get("session_id"):
                        self.grok_session = latest["session_id"]
                    if latest.get("is_error"):
                        raise RuntimeError("Grok invocation failed; see trial trace")
                    message = latest.get("result")
                else:
                    messages = [
                        entry.get("item", {}).get("text")
                        for _, entry in trace_events(host_log)
                        if entry.get("type") == "item.completed"
                        and entry.get("item", {}).get("type") == "agent_message"
                    ]
                    message = messages[-1] if messages else None
                if run.return_code:
                    raise RuntimeError("Author invocation failed; see trial trace")
                if not message or not message.strip():
                    return
                await self.checked(
                    env,
                    "find .project/tickets -type f \\( -name ticket.md -o -name spec.md \\) "
                    f"2>/dev/null | tar -czf {LOG}/{step:02}-pre-reply-plans.tar.gz -T -",
                )
                action, reply = await self.route(self.relay, step, message)
                if action == "finish":
                    return
                instruction = reply or CONTINUE_PROMPT
                step += 1
        except BaseException as error:
            primary_error = error
            raise
        finally:
            try:
                await self.checked(
                    env,
                    f"rm -f {CODEX_HOME}/auth.json && rm -rf {AGY_HOME} {GROK_HOME}",
                )
                try:
                    await self.checked(
                        env,
                        f"git status --porcelain --untracked-files=all > {LOG}/worktree-status.txt && git diff HEAD > {LOG}/workspace.diff",
                    )
                except Exception as error:  # noqa: BLE001 — optional diagnostics cannot hide the trial result
                    self.logger.warning(
                        "Could not capture the optional worktree diff: %s", error
                    )
                await self.checked(
                    env,
                    "find .project/tickets .project/principles.md .project/personas.md .project/surfaces.md .project/glossary.md "
                    ".safeword/state features src test tests README.md task.mjs "
                    f"-type f 2>/dev/null | tar -czf {LOG}/workflow-artifacts.tar.gz -T -",
                )
            except Exception as error:
                if primary_error is None:
                    raise
                primary_error.add_note(f"Intake cleanup also failed: {error}")
