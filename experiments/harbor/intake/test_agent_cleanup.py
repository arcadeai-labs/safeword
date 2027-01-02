import asyncio
import json
import os
import subprocess
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from intake.agent import IntakeAgent
from intake.agy_auth import login, run_agy_script


class IntakeCleanupTest(unittest.IsolatedAsyncioTestCase):
    def test_grok_sessions_identify_as_grok(self) -> None:
        with TemporaryDirectory() as directory:
            root = Path(directory)
            bundle = root / "bundle"
            bundle.mkdir()
            (bundle / "comparison.json").write_text(
                json.dumps(
                    {
                        "models": {
                            "grok": "grok-4.6",
                            "claude": "claude-opus-5-5",
                            "codex": "gpt-6.1-sol",
                        },
                        "versions": {"grok": "2.0.25"},
                    }
                )
            )
            with patch.dict(
                os.environ,
                {
                    "ASSESS_HOST": "grok",
                    "INTAKE_RUN": str(bundle),
                    "ASSESS_RELAY": str(root / "relay"),
                    "CLAUDE_CODE_OAUTH_TOKEN": "fixture-token",
                },
                clear=False,
            ):
                agent = IntakeAgent(logs_dir=root / "logs")
            self.assertEqual(agent.env["SAFEWORD_AGENT_RUNTIME"], "grok")

    def test_antigravity_wrapper_shares_state_home_with_host_verifier(self) -> None:
        with TemporaryDirectory() as directory:
            root = Path(directory)
            bundle = root / "bundle"
            bundle.mkdir()
            (bundle / "comparison.json").write_text(
                json.dumps(
                    {
                        "models": {
                            "antigravity": "gemini-4-carbon-medium",
                            "claude": "claude-opus-5-5",
                            "codex": "gpt-6.1-sol",
                        },
                        "versions": {"antigravity": "1.6.4"},
                    }
                )
            )
            with patch.dict(
                os.environ,
                {
                    "ASSESS_HOST": "antigravity",
                    "INTAKE_RUN": str(bundle),
                    "ASSESS_RELAY": str(root / "relay"),
                    "CLAUDE_CODE_OAUTH_TOKEN": "fixture-token",
                },
                clear=False,
            ):
                agent = IntakeAgent(logs_dir=root / "logs")
            self.assertEqual(agent.env["XDG_STATE_HOME"], "/root/.local/state")

            agy_home = root / "agy-home"
            container_home = root / "container-home"
            bin_dir = root / "bin"
            container_home.mkdir()
            (container_home / ".gitconfig").write_text("[user]\n\tname = Harbor\n")
            bin_dir.mkdir()
            (bin_dir / "dbus-run-session").write_text(
                '#!/usr/bin/env bash\nshift\nexec "$@"\n'
            )
            (bin_dir / "gnome-keyring-daemon").write_text(
                "#!/usr/bin/env bash\nexit 0\n"
            )
            (bin_dir / "agy").write_text(
                '#!/usr/bin/env bash\nprintf "%s|%s" "$HOME" "$XDG_STATE_HOME"\n'
            )
            for script in bin_dir.iterdir():
                script.chmod(0o755)
            wrapper = root / "run-agy.sh"
            wrapper.write_text(run_agy_script(str(agy_home)))
            wrapper.chmod(0o755)

            default_state = subprocess.check_output(
                [str(wrapper)],
                env={
                    "PATH": f"{bin_dir}:{os.environ['PATH']}",
                    "HOME": str(container_home),
                },
                text=True,
            )
            self.assertEqual(default_state, f"{agy_home}|{container_home}/.local/state")
            self.assertEqual(
                (agy_home / ".gitconfig").read_text(), "[user]\n\tname = Harbor\n"
            )

            explicit_state = root / "shared-state"
            pinned_state = subprocess.check_output(
                [str(wrapper)],
                env={
                    "PATH": f"{bin_dir}:{os.environ['PATH']}",
                    "HOME": str(container_home),
                    "XDG_STATE_HOME": str(explicit_state),
                },
                text=True,
            )
            self.assertEqual(pinned_state, f"{agy_home}|{explicit_state}")

    def test_grok_login_writes_a_0600_account_file(self) -> None:
        from intake.grok_auth import login as grok_login

        with TemporaryDirectory() as directory:
            output = Path(directory) / "auth.json"
            captured: dict[str, list[str]] = {}

            class FakeProc:
                returncode = 0
                args = ("docker", "run")

                def __init__(self, args: list[str]) -> None:
                    captured["args"] = args
                    mount = next(
                        item for item in args if item.endswith(":/work")
                    ).removesuffix(":/work")
                    (Path(mount) / "auth.json").write_text('{"token":"fixture"}\n')

                def poll(self) -> int:
                    return 0

                def wait(self, timeout: float | None = None) -> int:
                    return 0

                def terminate(self) -> None:
                    return None

            with (
                patch(
                    "intake.grok_auth.ensure_auth_image",
                    return_value="grok-auth:2.0.25",
                ),
                patch("intake.grok_auth.subprocess.Popen", side_effect=FakeProc),
            ):
                grok_login(output)

            self.assertEqual(output.read_text(), '{"token":"fixture"}\n')
            self.assertEqual(output.stat().st_mode & 0o777, 0o600)
            inner = captured["args"][-1]
            self.assertIn("grok login --device-auth", inner)
            self.assertIn(f"chown {os.getuid()}:{os.getgid()} /work/auth.json", inner)

    def test_agy_login_restores_host_ownership_and_writes_0600_archive(self) -> None:
        with TemporaryDirectory() as directory:
            output = Path(directory) / "auth.tar"
            captured: dict[str, list[str]] = {}

            class FakeProc:
                returncode = 0
                args = ("docker", "run")

                def __init__(self, args: list[str]) -> None:
                    captured["args"] = args
                    mount = next(
                        item for item in args if item.endswith(":/work")
                    ).removesuffix(":/work")
                    (Path(mount) / "auth.tar").write_bytes(b"tar-bytes")

                def poll(self) -> int:
                    return 0

                def wait(self, timeout: float | None = None) -> int:
                    return 0

                def terminate(self) -> None:
                    return None

            with (
                patch(
                    "intake.agy_auth.ensure_auth_image", return_value="agy-auth:1.6.4"
                ),
                patch("intake.agy_auth.subprocess.Popen", side_effect=FakeProc),
            ):
                login(output, no_browser=True)

            self.assertEqual(output.read_bytes(), b"tar-bytes")
            self.assertEqual(output.stat().st_mode & 0o777, 0o600)
            inner = captured["args"][-1]
            self.assertIn(f"chown {os.getuid()}:{os.getgid()} /work/auth.tar", inner)
            self.assertIn(f"chown -R {os.getuid()}:{os.getgid()} /work", inner)

    async def test_setup_error_removes_login_and_preserves_failure(self) -> None:
        agent = Mock(
            spec=IntakeAgent,
            host="claude",
            expected="fixture",
            checked=AsyncMock(side_effect=[None, RuntimeError("setup failed"), None]),
            record=AsyncMock(side_effect=RuntimeError("evidence unavailable")),
        )
        env = AsyncMock()
        with self.assertRaisesRegex(RuntimeError, "setup failed") as caught:
            await IntakeAgent.setup(agent, env)
        self.assertTrue(
            any(
                "/root/intake-codex/auth.json" in call.args[1]
                for call in agent.checked.await_args_list
                if len(call.args) > 1
            )
        )
        self.assertTrue(
            any(
                "/root/intake-agy" in call.args[1]
                for call in agent.checked.await_args_list
                if len(call.args) > 1
            )
        )
        self.assertIn("evidence unavailable", caught.exception.__notes__[0])

    async def test_setup_failure_or_cancellation_removes_the_grok_login(self) -> None:
        for failure in (RuntimeError("setup failed"), asyncio.CancelledError()):
            with self.subTest(failure=type(failure).__name__):
                agent = Mock(
                    spec=IntakeAgent,
                    host="grok",
                    expected="fixture",
                    checked=AsyncMock(side_effect=[None, failure, None]),
                    record=AsyncMock(),
                )
                with self.assertRaises(type(failure)):
                    await IntakeAgent.setup(agent, AsyncMock())
                self.assertIn("/root/intake-grok", agent.checked.await_args.args[1])
                self.assertIn("rm -rf", agent.checked.await_args.args[1])

    async def test_later_setup_failures_remove_every_login(self) -> None:
        from delivery.agent import DeliveryAgent
        from scenario.agent import ScenarioAgent

        for kind in (ScenarioAgent, DeliveryAgent):
            with self.subTest(agent=kind.__name__), TemporaryDirectory() as directory:
                agent = object.__new__(kind)
                agent.bundle = Path(directory)
                agent.env = {}
                commands: list[str] = []

                async def checked(
                    _env: object, command: str, cwd: str = "/app", *, log: list[str] = commands
                ) -> str:
                    log.append(command)
                    if command.startswith("git add"):
                        raise RuntimeError("late setup failed")
                    return ""

                env = AsyncMock()
                env.upload_file.side_effect = RuntimeError("late setup failed")
                with (
                    patch.object(agent, "checked", checked),
                    patch.object(IntakeAgent, "setup", AsyncMock()),
                    self.assertRaisesRegex(RuntimeError, "late setup failed"),
                ):
                    await agent.setup(env)
                for login_path in (
                    "/root/intake-codex/auth.json",
                    "/root/intake-agy",
                    "/root/intake-grok",
                ):
                    self.assertIn(login_path, commands[-1])

    async def test_initial_status_failure_removes_every_login(self) -> None:
        with TemporaryDirectory() as directory:
            agent = Mock(
                spec=IntakeAgent,
                relay=Path(directory),
                host="grok",
                checked=AsyncMock(side_effect=RuntimeError("status timed out")),
            )
            with self.assertRaisesRegex(RuntimeError, "status timed out"):
                await IntakeAgent.run(agent, "go", AsyncMock(), Mock())
            commands = [call.args[1] for call in agent.checked.await_args_list]
            self.assertTrue(any("rm -rf" in c and "intake-grok" in c for c in commands))

    async def run_trial(
        self, author_result: SimpleNamespace | Exception, failing_command: str
    ) -> None:
        with TemporaryDirectory() as directory:
            relay = Path(directory)
            agent = Mock(
                spec=IntakeAgent,
                relay=relay,
                host="claude",
                env={},
                author_command=Mock(return_value="author"),
                logger=Mock(),
            )
            commands = []

            async def checked(env: object, command: str) -> None:
                commands.append(command)
                if failing_command in command:
                    raise RuntimeError("collection failed")

            agent.checked = checked
            env = AsyncMock()
            env.exec.side_effect = [author_result, SimpleNamespace(return_code=0)]
            try:
                await IntakeAgent.run(agent, "fixture", env, Mock())
            finally:
                self.commands = commands
                self.logger = agent.logger

    async def test_trial_exit_removes_every_login(self) -> None:
        outcomes = (SimpleNamespace(return_code=0), RuntimeError("author failed"))
        for outcome in outcomes:
            with (
                self.subTest(outcome=type(outcome).__name__),
                TemporaryDirectory() as directory,
            ):
                try:
                    await self.run_trial(outcome, "no command fails")
                except RuntimeError as error:
                    self.assertIs(error, outcome)
                logins = [
                    Path(directory) / name
                    for name in (
                        "intake-codex/auth.json",
                        "intake-agy/keyring",
                        "intake-grok/auth.json",
                    )
                ]
                for login_file in logins:
                    login_file.parent.mkdir()
                    login_file.write_text("fixture")
                # Run the trial's own removal commands against a stand-in for /root.
                for command in self.commands:
                    if "rm -" in command:
                        await asyncio.to_thread(
                            subprocess.run,
                            ["bash", "-c", command.replace("/root/", f"{directory}/")],
                            check=True,
                        )
                self.assertEqual([f for f in logins if f.exists()], [])

    async def test_git_diagnostic_failure_still_collects_required_artifacts(
        self,
    ) -> None:
        await self.run_trial(SimpleNamespace(return_code=0), "git diff HEAD")
        self.assertTrue(
            any("workflow-artifacts.tar.gz" in cmd for cmd in self.commands)
        )
        self.logger.warning.assert_called()

    async def test_archive_failure_preserves_primary_error(self) -> None:
        with self.assertRaisesRegex(RuntimeError, "original author error") as caught:
            await self.run_trial(
                RuntimeError("original author error"), "workflow-artifacts.tar.gz"
            )
        self.assertTrue(
            any("collection failed" in note for note in caught.exception.__notes__)
        )

    async def test_required_archive_failure_is_visible_after_success(self) -> None:
        with self.assertRaisesRegex(RuntimeError, "collection failed"):
            await self.run_trial(
                SimpleNamespace(return_code=0), "workflow-artifacts.tar.gz"
            )
