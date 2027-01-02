"""Offline wiring for four-host Safeword on/off Harbor comparisons."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import AsyncMock, patch

from intake.run import HOSTS, ComparisonSnapshot, write_json

HERE = Path(__file__).resolve().parent
HARBOR = HERE.parent


def four_host_snapshot() -> ComparisonSnapshot:
    return {
        "models": {
            "author": "claude-haiku-5-5",
            "claude": "claude-opus-5-6",
            "codex": "gpt-6.2-sol",
            "antigravity": "gemini-4-carbon-medium",
            "grok": "grok-4.6",
        },
        "versions": {
            "claude": "2.1.326",
            "codex": "0.171.0",
            "antigravity": "1.6.4",
            "grok": "2.0.25",
        },
        "pricing": {
            "models": {
                "claude-haiku-5-5": {},
                "claude-opus-5-6": {},
                "gpt-6.2-sol": {},
                "gemini-4-carbon-medium": {},
                "grok-4.6": {},
            }
        },
        "effort": "medium",
        "antigravity_release": {
            "linux_amd64": {
                "url": "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.4-1/linux-x64/cli_linux_x64.tar.gz",
                "sha512": "a" * 128,
            },
            "linux_arm64": {
                "url": "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.4-1/linux-arm/cli_linux_arm64.tar.gz",
                "sha512": "b" * 128,
            },
        },
        "grok_release": {
            "linux_amd64": {
                "url": "https://storage.googleapis.com/grok-build-public-artifacts/cli/unified/agent-host-2.0.25-linux-x86_64",
                "sha256": "c" * 64,
            },
            "linux_arm64": {
                "url": "https://storage.googleapis.com/grok-build-public-artifacts/cli/unified/agent-host-2.0.25-linux-aarch64",
                "sha256": "d" * 64,
            },
        },
    }


class ComparisonCodingModelTest(unittest.TestCase):
    def test_each_host_uses_its_coding_default(self) -> None:
        from comparison.run import coding_model

        snapshot = four_host_snapshot()
        self.assertEqual(coding_model(snapshot, "claude"), "claude-haiku-5-5")
        self.assertEqual(coding_model(snapshot, "codex"), "gpt-6.2-sol")
        self.assertEqual(
            coding_model(snapshot, "antigravity"), "gemini-4-carbon-medium"
        )
        self.assertEqual(coding_model(snapshot, "grok"), "grok-4.6")
        self.assertNotEqual(
            coding_model(snapshot, "codex"), snapshot["models"]["author"]
        )


class ComparisonFixtureTest(unittest.TestCase):
    def setUp(self) -> None:
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)

    def test_simple_fix_image_pins_all_four_host_clis(self) -> None:
        from comparison.run import materialize_task

        snapshot = four_host_snapshot()
        destination = self.root / "simple-fix"
        materialize_task(snapshot, destination, "simple-fix")
        docker = (destination / "environment/Dockerfile").read_text()
        self.assertIn("ARG CLAUDE_VERSION=2.1.326", docker)
        self.assertIn("ARG CODEX_VERSION=0.171.0", docker)
        self.assertIn("ARG AGY_VERSION=1.6.4", docker)
        self.assertIn("ARG GROK_VERSION=2.0.25", docker)
        self.assertIn("@openai/codex@", docker)
        self.assertLess(docker.index("FROM "), docker.index("ARG CLAUDE_VERSION"))
        self.assertTrue((destination / "instruction.md").is_file())
        self.assertTrue((destination / "tests/test.sh").is_file())
        source = (HARBOR / "simple-fix/environment/Dockerfile").read_text()
        self.assertIn("eslint@", source)
        self.assertIn("@cucumber/cucumber", source)
        proof = (HARBOR / "false-done/environment/Dockerfile").read_text()
        self.assertIn("eslint@", proof)
        self.assertIn("@cucumber/cucumber", proof)

    def test_unknown_task_stops_before_prepare(self) -> None:
        from comparison.run import materialize_task

        with self.assertRaisesRegex(ValueError, "Unknown eval task"):
            materialize_task(four_host_snapshot(), self.root / "missing", "not-a-task")

    def test_codex_only_dockerfile_still_receives_the_other_host_cli_pins(self) -> None:
        from comparison.run import inject_host_clis

        docker = inject_host_clis(
            "FROM node:22-bookworm\n"
            "RUN npm install -g @openai/codex@0.171.0\n"
            "WORKDIR /app\n"
        )
        self.assertIn("ARG CLAUDE_VERSION", docker)
        self.assertIn("ARG CODEX_VERSION", docker)
        self.assertIn("ARG AGY_VERSION", docker)
        self.assertIn("ARG GROK_VERSION", docker)
        self.assertIn("@anthropic-ai/claude-code@", docker)
        self.assertIn("@openai/codex@", docker)
        self.assertLess(docker.index("FROM "), docker.index("ARG CLAUDE_VERSION"))

    def test_hardcoded_claude_and_codex_dockerfile_still_receives_grok_and_agy(self) -> None:
        from comparison.run import inject_host_clis

        docker = inject_host_clis(
            "FROM node:22-bookworm\n"
            "RUN npm install -g @anthropic-ai/claude-code@2.1.0 @openai/codex@0.1.0\n"
            "WORKDIR /app\n"
        )
        self.assertIn("/usr/local/bin/agy", docker)
        self.assertIn("/usr/local/bin/grok", docker)


class ComparisonLaunchTest(unittest.TestCase):
    def setUp(self) -> None:
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()
        self.snapshot = four_host_snapshot()
        write_json(self.root / "comparison.json", self.snapshot)
        (self.root / "build.json").write_text(
            json.dumps(
                {
                    "verified_commit": "abc",
                    "archive_sha256": "x",
                    "fixture": "simple-fix",
                }
            )
        )
        (self.root / "fixture").mkdir()
        (self.root / "bundle.tar").write_bytes(b"bundle")

    def test_launch_selects_the_host_coding_model_and_records_the_arm(self) -> None:
        from comparison.run import launch_arm

        captured: dict[str, object] = {}

        def fake_launch(directory, host, policy, budget, *, agent, model=None):
            captured.update(
                directory=directory,
                host=host,
                policy=policy,
                budget=budget,
                agent=agent,
                model=model,
                arm=os.environ.get("SAFEWORD_EVAL_ARM"),
            )

        with (
            patch.dict(
                os.environ,
                {
                    "SAFEWORD_EVAL_CODEX_REVIEW_AUTH": str(
                        self.root / "codex-auth.json"
                    ),
                    "CLAUDE_CODE_OAUTH_TOKEN": "token",
                },
            ),
            patch("comparison.run.launch", side_effect=fake_launch),
        ):
            (self.root / "codex-auth.json").write_text("{}")
            launch_arm(self.root, "codex", "baseline", "simple-fix", 0.5)

        self.assertEqual(captured["host"], "codex")
        self.assertEqual(captured["arm"], "baseline")
        self.assertEqual(captured["agent"], "comparison.agent:ComparisonHostAgent")
        self.assertEqual(captured["budget"], 0.5)
        self.assertEqual(captured["model"], "gpt-6.2-sol")

    def test_path_task_launch_uses_a_case_name_policy(self) -> None:
        from intake.run import launch

        from comparison.run import launch_arm

        (self.root / "codex-auth.json").write_text("{}")
        captured: dict[str, object] = {}

        def fake_harbor(command, **kwargs):
            jobs = Path(command[command.index("--jobs-dir") + 1])
            reward = jobs / "harbor" / "trial" / "verifier" / "reward.json"
            reward.parent.mkdir(parents=True)
            reward.write_text("{}")
            return type("Result", (), {"returncode": 0})()

        def validating_launch(directory, host, policy, budget, *, agent, model=None):
            captured["policy"] = policy
            return launch(directory, host, policy, budget, agent=agent, model=model)

        with (
            patch.dict(
                os.environ,
                {
                    "SAFEWORD_EVAL_CODEX_REVIEW_AUTH": str(
                        self.root / "codex-auth.json"
                    ),
                    "CLAUDE_CODE_OAUTH_TOKEN": "token",
                },
            ),
            patch("comparison.run.launch", side_effect=validating_launch),
            patch("intake.run.subprocess.run", side_effect=fake_harbor),
        ):
            launch_arm(
                self.root,
                "codex",
                "checkout",
                "jobs/workflow-routing-fixtures/seat-booking",
                0.5,
            )

        self.assertEqual(captured["policy"], "seat-booking-checkout")
        self.assertTrue(
            (self.root / "trials" / "seat-booking-checkout" / "codex").is_dir()
        )

    def test_unknown_arm_is_rejected(self) -> None:
        from comparison.run import launch_arm

        with self.assertRaisesRegex(ValueError, "Unknown comparison arm"):
            launch_arm(self.root, "grok", "release", "simple-fix", 1)

    def test_aliases_normalize_to_canonical_hosts(self) -> None:
        from comparison.run import launch_arm

        seen: list[str] = []

        def fake_launch(directory, host, policy, budget, *, agent, model=None):
            seen.append(host)

        with patch("comparison.run.launch", side_effect=fake_launch):
            launch_arm(self.root, "agy", "checkout", "simple-fix", 1)
            launch_arm(self.root, "grok-build", "baseline", "simple-fix", 1)
        self.assertEqual(seen, ["antigravity", "grok"])


class ComparisonAgentArmTest(unittest.TestCase):
    def agent(self, host: str, arm: str):
        from comparison.agent import ComparisonHostAgent

        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        write_json(root / "comparison.json", four_host_snapshot())
        env = {
            "ASSESS_HOST": host,
            "INTAKE_RUN": str(root),
            "ASSESS_RELAY": str(root / "relay"),
            "CLAUDE_CODE_OAUTH_TOKEN": "test",
            "SAFEWORD_EVAL_ARM": arm,
        }
        with patch.dict(os.environ, env):
            return ComparisonHostAgent(logs_dir=root)

    def test_baseline_author_command_does_not_stop_at_intake(self) -> None:
        for host in HOSTS:
            with self.subTest(host=host):
                command = self.agent(host, "baseline").author_command("Go", "out", 1)
                self.assertNotIn("stop_at_intake.py", command)
                effort = (
                    "--reasoning-effort medium" if host == "grok" else "--effort medium"
                )
                self.assertIn(effort, command)

    def test_checkout_uses_the_host_coding_model(self) -> None:
        agent = self.agent("codex", "checkout")
        self.assertEqual(agent.expected, "gpt-6.2-sol")
        command = agent.author_command("Go", "out", 1)
        self.assertIn("gpt-6.2-sol", command)
        self.assertNotIn("claude-haiku-5-5", command)

    def test_claude_on_off_uses_the_cheap_author_default(self) -> None:
        agent = self.agent("claude", "baseline")
        self.assertEqual(agent.expected, "claude-haiku-5-5")


class ComparisonRouteTest(unittest.IsolatedAsyncioTestCase):
    async def test_baseline_final_message_without_a_ticket_ends_the_run(self) -> None:
        from comparison.agent import ComparisonHostAgent

        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        write_json(root / "comparison.json", four_host_snapshot())
        env = {
            "ASSESS_HOST": "claude",
            "INTAKE_RUN": str(root),
            "ASSESS_RELAY": str(root / "relay"),
            "CLAUDE_CODE_OAUTH_TOKEN": "test",
            "SAFEWORD_EVAL_ARM": "baseline",
        }
        with patch.dict(os.environ, env):
            agent = ComparisonHostAgent(logs_dir=root)
        relay = root / "relay"
        relay.mkdir()

        action = await agent.route(relay, 1, "Fixed the lint error.")

        self.assertEqual(action, ("finish", None))
        self.assertEqual((relay / "01-request.md").read_text(), "Fixed the lint error.")

    async def test_completion_that_mentions_an_approval_still_ends_the_run(
        self,
    ) -> None:
        from comparison.agent import ComparisonHostAgent

        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        write_json(root / "comparison.json", four_host_snapshot())
        env = {
            "ASSESS_HOST": "claude",
            "INTAKE_RUN": str(root),
            "ASSESS_RELAY": str(root / "relay"),
            "CLAUDE_CODE_OAUTH_TOKEN": "test",
            "SAFEWORD_EVAL_ARM": "checkout",
        }
        with patch.dict(os.environ, env):
            agent = ComparisonHostAgent(logs_dir=root)
        relay = root / "relay"
        relay.mkdir()
        message = (
            "Fixed the retry limit. The independent review approved the change "
            "and tests pass."
        )

        action = await agent.route(relay, 1, message)

        self.assertEqual(action, ("finish", None))

    async def test_approval_request_that_ends_in_a_statement_keeps_going(self) -> None:
        from delivery.agent import REPLY

        from comparison.agent import ComparisonHostAgent

        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        write_json(root / "comparison.json", four_host_snapshot())
        env = {
            "ASSESS_HOST": "claude",
            "INTAKE_RUN": str(root),
            "ASSESS_RELAY": str(root / "relay"),
            "CLAUDE_CODE_OAUTH_TOKEN": "test",
            "SAFEWORD_EVAL_ARM": "checkout",
        }
        with patch.dict(os.environ, env):
            agent = ComparisonHostAgent(logs_dir=root)
        relay = root / "relay"
        relay.mkdir()
        message = "Do you approve this plan? I'll start once you confirm."

        action = await agent.route(relay, 1, message)

        self.assertEqual(action, ("reply", REPLY))
        self.assertEqual((relay / "01-request.md").read_text(), message)

    async def test_statement_approval_checkpoint_keeps_going(self) -> None:
        from delivery.agent import REPLY

        from comparison.agent import ComparisonHostAgent

        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        write_json(root / "comparison.json", four_host_snapshot())
        env = {
            "ASSESS_HOST": "claude",
            "INTAKE_RUN": str(root),
            "ASSESS_RELAY": str(root / "relay"),
            "CLAUDE_CODE_OAUTH_TOKEN": "test",
            "SAFEWORD_EVAL_ARM": "checkout",
        }
        with patch.dict(os.environ, env):
            agent = ComparisonHostAgent(logs_dir=root)
        relay = root / "relay"
        relay.mkdir()

        action = await agent.route(relay, 1, "Reply approve to continue.")

        self.assertEqual(action, ("reply", REPLY))

    async def test_quoted_approval_checkpoint_keeps_going(self) -> None:
        from delivery.agent import REPLY

        from comparison.agent import ComparisonHostAgent

        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        write_json(root / "comparison.json", four_host_snapshot())
        env = {
            "ASSESS_HOST": "claude",
            "INTAKE_RUN": str(root),
            "ASSESS_RELAY": str(root / "relay"),
            "CLAUDE_CODE_OAUTH_TOKEN": "test",
            "SAFEWORD_EVAL_ARM": "checkout",
        }
        with patch.dict(os.environ, env):
            agent = ComparisonHostAgent(logs_dir=root)
        relay = root / "relay"
        relay.mkdir()

        action = await agent.route(relay, 1, 'Reply "approve" to continue.')

        self.assertEqual(action, ("reply", REPLY))

    async def test_go_ahead_checkpoint_keeps_going(self) -> None:
        from delivery.agent import REPLY

        from comparison.agent import ComparisonHostAgent

        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        write_json(root / "comparison.json", four_host_snapshot())
        env = {
            "ASSESS_HOST": "claude",
            "INTAKE_RUN": str(root),
            "ASSESS_RELAY": str(root / "relay"),
            "CLAUDE_CODE_OAUTH_TOKEN": "test",
            "SAFEWORD_EVAL_ARM": "checkout",
        }
        with patch.dict(os.environ, env):
            agent = ComparisonHostAgent(logs_dir=root)
        relay = root / "relay"
        relay.mkdir()

        action = await agent.route(relay, 1, "Waiting for your go-ahead.")

        self.assertEqual(action, ("reply", REPLY))

    async def test_repeated_questions_stop_at_the_reply_cap(self) -> None:
        from delivery.agent import MAX_REPLIES

        from comparison.agent import ComparisonHostAgent

        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        write_json(root / "comparison.json", four_host_snapshot())
        env = {
            "ASSESS_HOST": "claude",
            "INTAKE_RUN": str(root),
            "ASSESS_RELAY": str(root / "relay"),
            "CLAUDE_CODE_OAUTH_TOKEN": "test",
            "SAFEWORD_EVAL_ARM": "checkout",
        }
        with patch.dict(os.environ, env):
            agent = ComparisonHostAgent(logs_dir=root)
        relay = root / "relay"
        relay.mkdir()

        action = await agent.route(relay, MAX_REPLIES + 1, "Anything else?")

        self.assertEqual(action, ("finish", None))


class ComparisonBaselineSetupTest(unittest.IsolatedAsyncioTestCase):
    async def test_baseline_setup_records_safeword_inactive(self) -> None:
        from comparison.agent import ComparisonHostAgent

        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        write_json(root / "comparison.json", four_host_snapshot())
        env = {
            "ASSESS_HOST": "codex",
            "INTAKE_RUN": str(root),
            "ASSESS_RELAY": str(root / "relay"),
            "CLAUDE_CODE_OAUTH_TOKEN": "test",
            "SAFEWORD_EVAL_ARM": "baseline",
            "SAFEWORD_EVAL_CODEX_REVIEW_AUTH": str(root / "codex-auth.json"),
        }
        (root / "codex-auth.json").write_text("{}")
        recorded: dict[str, object] = {}

        async def checked(_environment: object, command: str) -> str:
            if command == "git rev-parse --show-toplevel":
                return "/app"
            if command == "git rev-parse HEAD":
                return "abc123"
            if command.endswith(" --version"):
                versions = four_host_snapshot()["versions"]
                for provider, version in versions.items():
                    if command.startswith(
                        {
                            "claude": "claude",
                            "codex": "codex",
                            "antigravity": "agy",
                            "grok": "grok",
                        }[provider]
                    ):
                        return f"{provider} {version}"
                return command
            if command.startswith("command -v "):
                raise RuntimeError("missing")
            return "ok"

        async def record(
            _environment: object, name: str, details: dict[str, object]
        ) -> None:
            recorded[name] = details

        with patch.dict(os.environ, env):
            agent = ComparisonHostAgent(logs_dir=root)
            agent.checked = checked  # type: ignore[method-assign]
            agent.record = record  # type: ignore[method-assign]
            environment = AsyncMock()
            await agent.setup(environment)

        evidence = recorded["setup-evidence.json"]
        self.assertEqual(evidence["arm"], "baseline")
        self.assertEqual(evidence["safeword"], "inactive")
        self.assertEqual(evidence["status"], "ready")

    async def test_baseline_setup_failure_scrubs_host_credentials(self) -> None:
        from intake.agent import CODEX_HOME
        from intake.agy_auth import AGY_HOME
        from intake.grok_auth import GROK_HOME

        from comparison.agent import ComparisonHostAgent

        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        write_json(root / "comparison.json", four_host_snapshot())
        env = {
            "ASSESS_HOST": "codex",
            "INTAKE_RUN": str(root),
            "ASSESS_RELAY": str(root / "relay"),
            "CLAUDE_CODE_OAUTH_TOKEN": "test",
            "SAFEWORD_EVAL_ARM": "baseline",
            "SAFEWORD_EVAL_CODEX_REVIEW_AUTH": str(root / "codex-auth.json"),
        }
        (root / "codex-auth.json").write_text("{}")
        commands: list[str] = []
        recorded: dict[str, object] = {}

        async def checked(_environment: object, command: str) -> str:
            commands.append(command)
            if command == "git rev-parse --show-toplevel":
                return "/app"
            if command == "git rev-parse HEAD":
                return "abc123"
            if command.endswith(" --version"):
                versions = four_host_snapshot()["versions"]
                for provider, version in versions.items():
                    binary = {
                        "claude": "claude",
                        "codex": "codex",
                        "antigravity": "agy",
                        "grok": "grok",
                    }[provider]
                    if command.startswith(binary):
                        return f"{provider} {version}"
                return command
            if command.startswith("touch "):
                raise RuntimeError("meter failed")
            if command.startswith("command -v "):
                raise RuntimeError("missing")
            return "ok"

        async def record(
            _environment: object, name: str, details: dict[str, object]
        ) -> None:
            recorded[name] = details

        with patch.dict(os.environ, env):
            agent = ComparisonHostAgent(logs_dir=root)
            agent.checked = checked  # type: ignore[method-assign]
            agent.record = record  # type: ignore[method-assign]
            environment = AsyncMock()
            with self.assertRaisesRegex(RuntimeError, "meter failed"):
                await agent.setup(environment)

        self.assertIn(
            f"rm -f {CODEX_HOME}/auth.json && rm -rf {AGY_HOME} {GROK_HOME}",
            commands,
        )
        evidence = recorded["setup-evidence.json"]
        self.assertEqual(evidence["status"], "setup_failure")

    async def test_baseline_setup_rejects_an_enrolled_workspace(self) -> None:
        from comparison.agent import ComparisonHostAgent

        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        write_json(root / "comparison.json", four_host_snapshot())
        env = {
            "ASSESS_HOST": "codex",
            "INTAKE_RUN": str(root),
            "ASSESS_RELAY": str(root / "relay"),
            "CLAUDE_CODE_OAUTH_TOKEN": "test",
            "SAFEWORD_EVAL_ARM": "baseline",
            "SAFEWORD_EVAL_CODEX_REVIEW_AUTH": str(root / "codex-auth.json"),
        }
        (root / "codex-auth.json").write_text("{}")
        recorded: dict[str, object] = {}

        async def checked(_environment: object, command: str) -> str:
            if command == "git rev-parse --show-toplevel":
                return "/app"
            if command == "git rev-parse HEAD":
                return "abc123"
            if "enrolled" in command or ".safeword" in command:
                return "enrolled"
            if command.endswith(" --version"):
                versions = four_host_snapshot()["versions"]
                for provider, version in versions.items():
                    binary = {
                        "claude": "claude",
                        "codex": "codex",
                        "antigravity": "agy",
                        "grok": "grok",
                    }[provider]
                    if command.startswith(binary):
                        return f"{provider} {version}"
                return command
            if command.startswith("command -v "):
                raise RuntimeError("missing")
            return "ok"

        async def record(
            _environment: object, name: str, details: dict[str, object]
        ) -> None:
            recorded[name] = details

        with patch.dict(os.environ, env):
            agent = ComparisonHostAgent(logs_dir=root)
            agent.checked = checked  # type: ignore[method-assign]
            agent.record = record  # type: ignore[method-assign]
            environment = AsyncMock()
            with self.assertRaisesRegex(ValueError, "safeword"):
                await agent.setup(environment)

        evidence = recorded["setup-evidence.json"]
        self.assertEqual(evidence["status"], "setup_failure")
        self.assertNotEqual(evidence.get("safeword"), "inactive")

    async def test_baseline_setup_rejects_a_legacy_handbook_marker(self) -> None:
        from comparison.agent import ComparisonHostAgent

        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        write_json(root / "comparison.json", four_host_snapshot())
        env = {
            "ASSESS_HOST": "codex",
            "INTAKE_RUN": str(root),
            "ASSESS_RELAY": str(root / "relay"),
            "CLAUDE_CODE_OAUTH_TOKEN": "test",
            "SAFEWORD_EVAL_ARM": "baseline",
            "SAFEWORD_EVAL_CODEX_REVIEW_AUTH": str(root / "codex-auth.json"),
        }
        (root / "codex-auth.json").write_text("{}")
        recorded: dict[str, object] = {}

        async def checked(_environment: object, command: str) -> str:
            if command == "git rev-parse --show-toplevel":
                return "/app"
            if command == "git rev-parse HEAD":
                return "abc123"
            if "SAFEWORD.md" in command:
                return "enrolled"
            if command.endswith(" --version"):
                versions = four_host_snapshot()["versions"]
                for provider, version in versions.items():
                    binary = {
                        "claude": "claude",
                        "codex": "codex",
                        "antigravity": "agy",
                        "grok": "grok",
                    }[provider]
                    if command.startswith(binary):
                        return f"{provider} {version}"
                return command
            if command.startswith("command -v "):
                raise RuntimeError("missing")
            return "ok"

        async def record(
            _environment: object, name: str, details: dict[str, object]
        ) -> None:
            recorded[name] = details

        with patch.dict(os.environ, env):
            agent = ComparisonHostAgent(logs_dir=root)
            agent.checked = checked  # type: ignore[method-assign]
            agent.record = record  # type: ignore[method-assign]
            environment = AsyncMock()
            with self.assertRaisesRegex(ValueError, "safeword"):
                await agent.setup(environment)

        evidence = recorded["setup-evidence.json"]
        self.assertEqual(evidence["status"], "setup_failure")
        self.assertNotEqual(evidence.get("safeword"), "inactive")


class ComparisonCliTest(unittest.TestCase):
    def test_cli_accepts_each_canonical_host(self) -> None:
        from comparison.run import parse_args

        for host in HOSTS:
            with self.subTest(host=host):
                args = parse_args(
                    [
                        "jobs/on-off",
                        host,
                        "--comparison",
                        "jobs/models.json",
                    ]
                )
                self.assertEqual(args.host, host)
                self.assertEqual(args.arms, ["baseline", "checkout"])

    def test_cli_reports_harbor_process_failure(self) -> None:
        from comparison.run import main

        with (
            patch(
                "comparison.run.prepare_comparison",
                side_effect=subprocess.CalledProcessError(1, ["harbor"]),
            ),
            patch.object(
                sys,
                "argv",
                [
                    "comparison.run",
                    "jobs/on-off",
                    "claude",
                    "--comparison",
                    "jobs/models.json",
                ],
            ),
            self.assertRaises(SystemExit) as raised,
        ):
            main()

        self.assertIn("harbor", str(raised.exception))
