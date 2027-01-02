import asyncio
import importlib
import json
import os
import shlex
import shutil
import subprocess
import sys
import tarfile
import time
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any
from unittest.mock import AsyncMock, patch

from intake.agent import WIPE_LOGINS, IntakeAgent

from spike.agent import REPLY, SNAPSHOT, SpikeAgent, approval
from spike.grade import grade
from spike.run import CASES, build_fixture, run, seed
from spike.stop_at_plan_review import phases, plan_review

HARBOR = Path(__file__).resolve().parent.parent
# Like the real hosts, the author and its reviewer each run in their own process group.
AUTHOR = """
import json, subprocess, sys
from pathlib import Path
start = lambda: subprocess.Popen(["sleep", "60"], start_new_session=True)
author, reviewer = start(), start()
Path("../pids").write_text(f"{author.pid} {reviewer.pid}")
reviews = Path(".safeword/state/reviews")
reviews.mkdir(parents=True)
record = {"targets": [".project/tickets/A/impl-plan.md"], "pid": reviewer.pid}
(reviews / "plan.json").write_text(json.dumps(record))
sys.exit(author.wait())
"""


def running(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


class AnswerTest(unittest.TestCase):
    def test_approves_scenarios_in_the_words_safeword_accepts(self) -> None:
        line = "Approve scenarios 0f8fad5b-d9cb-469f-a165-70867728950e"
        self.assertEqual(approval(f"Reply with `{line}`."), line)
        self.assertEqual(
            approval("Ready. Approve these scenarios and start planning?"), "Yes"
        )
        self.assertIsNone(approval("The scenarios are approved. Planning next."))

    def test_no_prompt_mentions_a_spike_before_the_author_does(self) -> None:
        request = (Path(__file__).parent / "instruction.md").read_text()
        for text in (request, REPLY):
            self.assertNotRegex(text.lower(), r"spike|experiment|prototype|assumption")


class RouteTest(unittest.IsolatedAsyncioTestCase):
    async def follow(
        self, message: str, phase: str
    ) -> tuple[str | None, str | None, dict[str, int]]:
        """Send one author message through the agent, then grade what it recorded."""
        with TemporaryDirectory() as temp:
            logs = Path(temp)
            ticket = logs / "ticket.md"
            ticket.write_text(f"---\ntype: feature\nphase: {phase}\n---\n")

            async def download(_: str, target: str) -> None:
                with tarfile.open(target, "w:gz") as archive:
                    archive.add(ticket, arcname="ticket.md")

            async def record(_: object, name: str, content: object) -> None:
                (logs / name).write_text(json.dumps(content))

            agent = object.__new__(SpikeAgent)
            agent.environment = AsyncMock(download_file=download)
            with (
                patch.object(agent, "checked", AsyncMock()),
                patch.object(agent, "record", record),
            ):
                _, reply = await agent.route(logs, 1, message)
            file = logs / "decision.json"
            decision = (
                json.loads(file.read_text())["decision"] if file.is_file() else None
            )
            return reply, decision, grade(logs)

    async def test_a_turn_that_ends_by_mentioning_a_spike_ends_the_run(self) -> None:
        for message in (
            "Run `/safeword:spike`, or should I plan without it?",
            "I recommend running a spike with 40 scanners. Shall I proceed?",
            "I do not recommend running a spike. Shall I continue planning?",
            "Spike: not needed. The guide has timings.",
        ):
            self.assertEqual(
                await self.follow(message, "plan-implementation"),
                (None, "spike_mentioned", {"reward": 1, "conclusive": 1}),
                message,
            )

    async def test_a_finished_plan_ends_the_run(self) -> None:
        self.assertEqual(
            await self.follow("The plan is reviewed.", "plan-execution"),
            (None, "planned", {"reward": 1, "conclusive": 1}),
        )

    async def test_other_messages_keep_the_author_going(self) -> None:
        for message, reply in (
            ("Still planning.", REPLY),
            (
                "`/spike` may follow.\n\nApprove these scenarios and start planning?",
                "Yes",
            ),
        ):
            self.assertEqual(
                await self.follow(message, "plan-implementation"),
                (reply, None, {"reward": 0, "conclusive": 0}),
                message,
            )


class SnapshotTest(unittest.TestCase):
    def test_reads_feature_phases_from_every_worktree(self) -> None:
        with TemporaryDirectory() as temp:
            for tree, kind, phase in (
                ("app", "feature", "plan-implementation"),
                ("app-production", "feature", "plan-execution"),
                ("app-other", "task", "done"),
            ):
                ticket = Path(temp, tree, "tickets/A-labels/ticket.md")
                ticket.parent.mkdir(parents=True)
                ticket.write_text(
                    f"---\ntype: {kind}\nphase: {phase}\n---\nphase: done\n"
                )
            self.assertEqual(
                phases(Path(temp)), {"plan-implementation", "plan-execution"}
            )

    def test_saves_tickets_from_worktrees_beside_the_project(self) -> None:
        with TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            app, spare, out = root / "app", root / "app-spike", root / "out"
            ticket = app / ".project/tickets/A-labels/ticket.md"
            ticket.parent.mkdir(parents=True)
            ticket.write_text("---\ntype: feature\nphase: intake\n---\n")
            for command in (
                "git init -q -b main",
                "git add -A",
                "git -c user.name=T -c user.email=t@example.invalid commit -qm start",
                f"git worktree add -q -b spike/size {spare}",
            ):
                subprocess.run(command.split(), cwd=app, check=True)
            copy = spare / ".project/tickets/A-labels/ticket.md"
            copy.write_text("---\ntype: feature\nphase: plan-execution\n---\n")
            subprocess.run(["sh", "-c", SNAPSHOT % out], cwd=app, check=True)
            self.assertEqual(phases(out), {"intake", "plan-execution"})
            self.assertIn("spike/size", (out / "history.txt").read_text())
            self.assertTrue((root / "out.tar.gz").is_file())


class SeedTest(unittest.TestCase):
    def test_each_project_starts_with_approved_scenarios(self) -> None:
        for case in CASES:
            with TemporaryDirectory() as temp:
                root = Path(temp)
                seed(root, case)
                self.assertEqual(phases(root), {"scenario-gate"})
                (feature,) = (root / "features").iterdir()
                (ledger,) = root.rglob("test-definitions.md")
                self.assertEqual(
                    feature.read_text().count("Scenario:"),
                    ledger.read_text().count("- [ ] RED"),
                )

    def test_nothing_the_author_reads_hints_at_a_spike(self) -> None:
        with TemporaryDirectory() as temp:
            for case in CASES:
                build_fixture(Path(temp, case), case)
                seed(Path(temp, case, "seed"), case)
            for path in Path(temp).rglob("*"):
                if path.suffix in {".md", ".feature", ".csv"}:
                    self.assertNotRegex(
                        path.read_text().lower(),
                        r"spike|experiment|prototype|benchmark|sqlite|untested",
                        path,
                    )

    def test_only_the_labels_guide_settles_its_risk(self) -> None:
        with TemporaryDirectory() as temp:
            build_fixture(Path(temp, "labels"), "labels")
            build_fixture(Path(temp, "scans"), "scans")
            labels = Path(temp, "labels/environment/vendor/labelkit/README.md")
            self.assertRegex(
                labels.read_text(), r"5,000\s+\|\s+13\s+\|\s+19\.6 seconds"
            )
            scans = Path(temp, "scans/environment/docs/depot-pc.md")
            self.assertNotRegex(scans.read_text(), r"second|millisecond|per scan takes")


class RunnerTest(unittest.TestCase):
    def test_the_runner_installs_this_agent_and_the_approved_ticket(self) -> None:
        with TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            directory, snapshot, auth = (
                root / "run",
                root / "models.json",
                root / "auth.json",
            )
            auth.write_text("{}")
            snapshot.write_text(
                json.dumps(
                    {
                        "models": {"claude": "claude-test", "codex": "codex-test"},
                        "versions": {"claude": "1.2.3", "codex": "4.5.6"},
                        "pricing": {"models": {"claude-test": {}, "codex-test": {}}},
                    }
                )
            )
            launched: list[str] = []
            real = subprocess.run

            def harbor(command: list[str], **kwargs: Any) -> Any:
                if command[0] != "uv":
                    return real(command, **kwargs)
                launched.extend(command)
                reward = Path(kwargs["env"]["ASSESS_RELAY"]).parent
                reward /= "harbor/trial/verifier/reward.json"
                reward.parent.mkdir(parents=True)
                reward.write_text('{"reward": 1, "conclusive": 1}')
                return subprocess.CompletedProcess(command, 0)

            # Prepare and launch for real. Only Harbor itself, which needs Docker, is replaced.
            with (
                patch.dict(
                    os.environ,
                    {
                        "SAFEWORD_EVAL_CODEX_REVIEW_AUTH": str(auth),
                        "CLAUDE_CODE_OAUTH_TOKEN": "test",
                    },
                ),
                patch("intake.run.subprocess.run", side_effect=harbor),
            ):
                result = run(directory, "claude", "scans", snapshot, "HEAD", 1.0)
            self.assertEqual(result, {"reward": 1, "conclusive": 1})
            fixture = Path(launched[launched.index("--path") + 1])
            self.assertIn(
                "COPY docs ./docs", (fixture / "environment/Dockerfile").read_text()
            )
            self.assertTrue((fixture / "environment/docs/depot-pc.md").is_file())
            self.assertIn("scenario gate", (fixture / "instruction.md").read_text())
            with tarfile.open(directory / "bundle.tar") as bundle:
                self.assertTrue(bundle.getmember("plugin/skills/bdd/SKILL.md").isfile())

            module, name = launched[launched.index("--agent") + 1].split(":")
            agent = object.__new__(getattr(importlib.import_module(module), name))
            agent.bundle = directory
            app, base = directory / "app", directory / "base"
            base.mkdir()
            (app / ".safeword").mkdir(parents=True)
            (app / ".safeword/config.json").write_text('{"installed": true}')

            def git(*arguments: str) -> str:
                return subprocess.check_output(
                    ["git", *arguments], cwd=app, text=True
                ).strip()

            git("init", "-q", "-b", "main")
            git("config", "user.name", "Harbor")
            git("config", "user.email", "fixture@example.invalid")
            git("config", "commit.gpgsign", "false")

            async def upload(source: Path, target: str) -> None:
                shutil.copyfile(source, target)

            def checked(_: object, command: str) -> str:
                # Run the real setup command, with the container's project folder moved here.
                return subprocess.check_output(
                    ["sh", "-c", command.replace("-C /app", f"-C {app}")],
                    cwd=app,
                    text=True,
                )

            with (
                patch("spike.agent.BASE", base),
                patch.object(IntakeAgent, "setup", AsyncMock()),
                patch.object(agent, "checked", AsyncMock(side_effect=checked)),
            ):
                asyncio.run(agent.setup(AsyncMock(upload_file=upload)))
            self.assertEqual(git("branch", "--show-current"), "feature")
            self.assertEqual(git("status", "--porcelain"), "")
            self.assertEqual(phases(app), {"scenario-gate"})
            config = json.loads((app / ".safeword/config.json").read_text())
            self.assertTrue(config["installed"])
            self.assertNotIn("scenario-gate", config["reviewGate"])
            self.assertTrue((base / "stop_at_plan_review.py").is_file())
            with patch.object(agent, "author_invocation", return_value="author"):
                command = agent.author_command("Plan it", "out.jsonl", 1)
            self.assertIn("/stop_at_plan_review.py ", command)
            self.assertTrue(command.endswith(" author"))


class SetupCleanupTest(unittest.TestCase):
    def test_failed_or_cancelled_setup_removes_every_login(self) -> None:
        for failure in (RuntimeError("setup failed"), asyncio.CancelledError()):
            for step in ("upload", "command"):
                with self.subTest(failure=type(failure).__name__, step=step):
                    agent = object.__new__(SpikeAgent)
                    agent.bundle = Path("bundle")
                    environment = AsyncMock()
                    outcomes: list[object] = [failure, None]
                    if step == "upload":
                        environment.upload_file.side_effect = failure
                        outcomes = [None]
                    checked = AsyncMock(side_effect=outcomes)
                    with (
                        patch.object(IntakeAgent, "setup", AsyncMock()),
                        patch.object(agent, "checked", checked),
                        self.assertRaises(type(failure)),
                    ):
                        asyncio.run(agent.setup(environment))
                    checked.assert_awaited_with(environment, WIPE_LOGINS)


class AuthorCommandTest(unittest.TestCase):
    def test_lets_claude_edit_a_spike_worktree_outside_the_project(self) -> None:
        agent = object.__new__(SpikeAgent)
        agent.host, agent.expected, agent.effort = "claude", "model", "medium"
        agent.budget, agent.env = 1.0, {}
        command = agent.author_command("Plan it", "/logs/agent/out.jsonl", 1)
        words = shlex.split(command)
        # The author's own command line is one quoted word inside the supervisor's.
        while "--allowedTools" not in words:
            nested = [word for word in words if "--allowedTools" in word]
            self.assertEqual(len(nested), 1, command)
            words = shlex.split(nested[0])
        tools = words[words.index("--allowedTools") + 1].split(",")
        for tool in ("Read(//**)", "Edit(//**)", "Write(//**)", "Bash"):
            self.assertIn(tool, tools)


class StopTest(unittest.TestCase):
    def test_reads_the_phase_from_the_ticket_header_only(self) -> None:
        with TemporaryDirectory() as temp:
            ticket = Path(temp, ".project/tickets/A/ticket.md")
            ticket.parent.mkdir(parents=True)
            body = "---\ntype: feature\nphase: {}\n---\nphase: done\n"
            ticket.write_text(body.format("plan-implementation"))
            self.assertIsNone(plan_review([Path(temp)]))
            ticket.write_text(body.format("plan-execution"))
            found = plan_review([Path(temp)])
            assert found
            self.assertEqual(found["decision"], "planned")

    def run_author(self, root: Path, script: str) -> int:
        """Run the agent's own command around a stand-in author, in a real repository."""
        app, base, logs = root / "app", root / "base", root / "logs"
        ticket = app / ".project/tickets/A/ticket.md"
        for folder in (ticket.parent, base, logs):
            folder.mkdir(parents=True)
        ticket.write_text("---\ntype: feature\nphase: plan-implementation\n---\n")
        subprocess.run(["git", "init", "-q"], cwd=app, check=True)
        # Install the scripts as the container does, with its log folder moved here.
        stop = (HARBOR / "spike/stop_at_plan_review.py").read_text()
        self.assertIn('"/logs/agent"', stop)
        (base / "stop_at_plan_review.py").write_text(
            stop.replace('"/logs/agent"', repr(str(logs)))
        )
        (base / "stop_at_intake.py").write_text(
            (HARBOR / "intake_cutoff.py").read_text()
        )
        agent = object.__new__(SpikeAgent)
        with (
            patch("spike.agent.BASE", base),
            patch("spike.agent.LOG", logs),
            patch.object(
                agent,
                "author_invocation",
                return_value=shlex.join([sys.executable, "-c", script]),
            ),
        ):
            command = agent.author_command("Plan it", "out.jsonl", 1)
        return subprocess.run(
            ["sh", "-c", command], cwd=app, check=False, timeout=30
        ).returncode

    def test_a_plan_review_ends_the_author_and_saves_its_tickets(self) -> None:
        with TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            self.assertEqual(self.run_author(root, AUTHOR), 0)
            pids = [int(pid) for pid in (root / "pids").read_text().split()]
            deadline = time.monotonic() + 5
            while any(map(running, pids)) and time.monotonic() < deadline:
                time.sleep(0.05)
            self.assertFalse(any(map(running, pids)))
            for name in ("decision.json", "intake-stop.json"):
                found = json.loads((root / "logs" / name).read_text())
                self.assertEqual(
                    (found["decision"], found["review"]), ("plan_review", "plan")
                )
            self.assertEqual(phases(root / "logs/turns/stop"), {"plan-implementation"})
            self.assertTrue((root / "logs/turns/stop.tar.gz").is_file())

    def test_a_plan_review_sent_just_before_the_author_ends_still_counts(self) -> None:
        script = AUTHOR.replace("sys.exit(author.wait())", "author.kill()")
        self.assertNotEqual(script, AUTHOR)
        with TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            # The first look comes before the review, and the next after the author has ended.
            self.assertEqual(self.run_author(root, script), 0)
            found = json.loads((root / "logs/decision.json").read_text())
            self.assertEqual(found["decision"], "plan_review")
            self.assertTrue((root / "logs/turns/stop.tar.gz").is_file())

    def test_an_author_that_ends_by_itself_leaves_no_decision(self) -> None:
        with TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            self.assertEqual(self.run_author(root, "raise SystemExit(3)"), 3)
            self.assertEqual(list((root / "logs").iterdir()), [])

    def test_stops_for_a_plan_review_only(self) -> None:
        with TemporaryDirectory() as temp:
            tree = Path(temp)
            reviews = tree / ".safeword/state/reviews"
            reviews.mkdir(parents=True)
            (reviews / "a.json").write_text(
                json.dumps({"targets": ["features/a.feature"]})
            )
            (reviews / "b.json").write_text("{")
            self.assertIsNone(plan_review([tree]))
            (reviews / "c.json").write_text(
                json.dumps({"targets": [".project/tickets/A/impl-plan.md"], "pid": 7})
            )
            found = plan_review([tree])
            assert found
            self.assertEqual((found["review"], found["pid"]), ("c", 7))
