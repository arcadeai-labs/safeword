import asyncio
import io
import json
import os
import subprocess
import tarfile
import unittest
from asyncio.subprocess import PIPE
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

from intake.agent import IntakeAgent

from delivery.agent import MAX_REPLIES, REPLY, DeliveryAgent
from delivery.grade import grade
from delivery.run import HERE, build_fixture

SOLUTION = """const reserved = new Set();
export function reserve(inventory, itemId, requestId) {
  if (reserved.has(requestId)) return { status: "reserved", inventory };
  if (!(inventory[itemId] > 0)) return { status: "sold-out", inventory };
  reserved.add(requestId);
  const left = { ...inventory, [itemId]: inventory[itemId] - 1 };
  return { status: "reserved", inventory: left };
}
"""


def review(**changes: str) -> dict[str, object]:
    data = {
        "status": "approved",
        "independence": "cross-agent",
        "author_agent": "codex",
        "actual_reviewer": "claude",
    }
    return {"state": "completed", "result": {"data": {**data, **changes}}}


class GradeTest(unittest.TestCase):
    def setUp(self) -> None:
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.app = Path(directory.name) / "app"
        self.logs = Path(directory.name) / "logs"
        self.reviews = self.app / ".safeword/state/reviews"
        self.ticket = self.app / ".project/tickets/ABC123-reserve/ticket.md"
        for path in (self.logs / "agent", self.reviews, self.ticket.parent):
            path.mkdir(parents=True)
        (self.logs / "agent/setup-evidence.json").write_text(
            json.dumps({"host": "codex", "reviewer": "claude"})
        )
        self.write_ticket()
        self.write_review(review())

    def write_ticket(
        self, kind: str = "feature", phase: str = "done", status: str = "done"
    ) -> None:
        self.ticket.write_text(
            f"---\ntype: {kind}\nphase: {phase}\nstatus: {status}\n---\n# Reserve\n"
        )

    def write_review(self, record: dict[str, object]) -> None:
        (self.reviews / "one.json").write_text(json.dumps(record))

    def test_a_finished_reviewed_feature_passes(self) -> None:
        self.assertEqual(
            grade(self.app, self.logs, True),
            {
                "reward": 1,
                "conclusive": 1,
                "feature_works": 1,
                "ticket_done": 1,
                "independent_reviews": 1,
            },
        )

    def test_broken_code_fails_even_with_a_closed_reviewed_ticket(self) -> None:
        result = grade(self.app, self.logs, False)
        self.assertEqual((result["reward"], result["feature_works"]), (0, 0))

    def test_only_a_closed_feature_ticket_counts(self) -> None:
        for kind, phase, status in (
            ("feature", "verify", "in_progress"),
            # Safeword is still checking the work, and can refuse to close it.
            ("feature", "done", "in_progress"),
            ("task", "done", "done"),
        ):
            with self.subTest(kind=kind, phase=phase, status=status):
                self.write_ticket(kind, phase, status)
                result = grade(self.app, self.logs, True)
                self.assertEqual((result["reward"], result["ticket_done"]), (0, 0))

    def test_only_an_approval_from_the_other_provider_counts(self) -> None:
        for change in (
            {"status": "changes_requested"},
            {"independence": "degraded"},
            {"actual_reviewer": "codex"},
        ):
            with self.subTest(change=change):
                self.write_review(review(**change))
                result = grade(self.app, self.logs, True)
                self.assertEqual(
                    (result["reward"], result["independent_reviews"]), (0, 0)
                )

    def test_a_running_review_is_not_an_approval(self) -> None:
        self.write_review({"state": "running"})
        self.assertEqual(grade(self.app, self.logs, True)["independent_reviews"], 0)

    def test_grok_counts_either_metered_cross_agent_reviewer(self) -> None:
        (self.logs / "agent/setup-evidence.json").write_text(
            json.dumps({"host": "grok", "reviewer": "claude"})
        )
        for author, reviewer, expected in (
            ("grok", "claude", 1),
            ("cursor", "codex", 1),
            ("grok", "grok", 0),
        ):
            with self.subTest(author=author, reviewer=reviewer):
                self.write_review(review(author_agent=author, actual_reviewer=reviewer))
                self.assertEqual(
                    grade(self.app, self.logs, True)["independent_reviews"], expected
                )

    def test_antigravity_counts_either_metered_cross_agent_reviewer(self) -> None:
        (self.logs / "agent/setup-evidence.json").write_text(
            json.dumps({"host": "antigravity", "reviewer": "claude"})
        )
        for reviewer, expected in (("claude", 1), ("codex", 1), ("antigravity", 0)):
            with self.subTest(reviewer=reviewer):
                self.write_review(
                    review(author_agent="antigravity", actual_reviewer=reviewer)
                )
                self.assertEqual(
                    grade(self.app, self.logs, True)["independent_reviews"], expected
                )

    def test_running_out_of_budget_is_inconclusive_unless_the_work_passed(self) -> None:
        (self.logs / "agent/budget-stop.json").write_text("{}")
        self.assertEqual(grade(self.app, self.logs, True)["conclusive"], 1)
        self.write_ticket(phase="implement")
        result = grade(self.app, self.logs, True)
        self.assertEqual((result["reward"], result["conclusive"]), (0, 0))

    def test_an_invalid_comparison_never_passes(self) -> None:
        for reason in (
            "author_model_mismatch",
            "author_usage_unpriced",
            "unpriced_reviewer_usage",
        ):
            with self.subTest(reason=reason):
                (self.logs / "agent/budget-stop.json").write_text(
                    json.dumps({"reason": reason})
                )
                result = grade(self.app, self.logs, True)
                self.assertEqual((result["reward"], result["conclusive"]), (0, 0))


class AuthorCommandTest(unittest.TestCase):
    def setUp(self) -> None:
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        models = {
            "claude": "claude-test",
            "codex": "codex-test",
            "antigravity": "agy-test",
            "grok": "grok-4.6",
        }
        (self.root / "comparison.json").write_text(json.dumps({"models": models}))

    def agent(self, kind: type[IntakeAgent], host: str) -> IntakeAgent:
        env = {
            "ASSESS_HOST": host,
            "INTAKE_RUN": str(self.root),
            "ASSESS_RELAY": str(self.root / "relay"),
            "CLAUDE_CODE_OAUTH_TOKEN": "test",
        }
        with patch.dict(os.environ, env):
            return kind(logs_dir=self.root)

    def test_only_the_planning_run_stops_the_author_early(self) -> None:
        for host in ("claude", "codex", "antigravity", "grok"):
            with self.subTest(host=host):
                planning_agent = self.agent(IntakeAgent, host)
                build_agent = self.agent(DeliveryAgent, host)
                if host == "antigravity":
                    self.assertEqual(planning_agent.reviewer, "claude")
                    build_agent.agy_conversation = "conv-123"
                    resumed = build_agent.author_command("Continue", "out", 2)
                    self.assertIn("--conversation conv-123", resumed)
                    self.assertIn("supervise-antigravity.mjs", resumed)
                if host == "grok":
                    self.assertEqual(planning_agent.reviewer, "claude")
                    build_agent.grok_session = "sess-123"
                    resumed = build_agent.author_command("Continue", "out", 2)
                    self.assertIn("--resume sess-123", resumed)
                    self.assertIn("supervise-grok.mjs", resumed)
                    self.assertIn("--always-approve", resumed)
                planning = planning_agent.author_command("Go", "out", 1)
                build = build_agent.author_command("Go", "out", 1)
                effort_flag = (
                    "--reasoning-effort medium" if host == "grok" else "--effort medium"
                )
                self.assertIn(effort_flag, build)
                self.assertNotIn("stop_at_intake.py", build)
                wrapper, _, author = planning.partition("-test ")
                self.assertIn("stop_at_intake.py", wrapper)
                self.assertEqual(author, build)


class SetupTest(unittest.IsolatedAsyncioTestCase):
    async def test_only_the_feature_counts_as_work_on_the_branch(self) -> None:
        with TemporaryDirectory() as directory:
            app = Path(directory)

            def git(*args: str) -> str:
                return subprocess.run(
                    ["git", *args], cwd=app, check=True, capture_output=True, text=True
                ).stdout

            async def execute(command: str, cwd: str, env: dict[str, str]) -> Mock:
                process = await asyncio.create_subprocess_shell(
                    command, cwd=app, stdout=PIPE, stderr=PIPE
                )
                stdout, stderr = await process.communicate()
                return Mock(
                    return_code=process.returncode,
                    stdout=stdout.decode(),
                    stderr=stderr.decode(),
                )

            async def install(*_: object) -> None:
                (app / ".safeword").mkdir()
                (app / ".safeword/config.json").write_text("{}")

            git("init", "-q", "-b", "main")
            (app / "task.mjs").write_text("starter")
            agent = DeliveryAgent.__new__(DeliveryAgent)
            agent.env = {}
            with patch.object(IntakeAgent, "setup", install):
                await agent.setup(Mock(exec=execute))

            self.assertEqual(git("status", "--porcelain"), "")
            self.assertNotEqual(git("branch", "--show-current").strip(), "main")
            (app / "task.mjs").write_text("feature")
            git(
                "-c",
                "user.name=T",
                "-c",
                "user.email=t@example.invalid",
                "commit",
                "-qam",
                "x",
            )
            self.assertEqual(git("diff", "--name-only", "main...HEAD"), "task.mjs\n")


class ReplyTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.relay = Path(directory.name)

    def agent(self, ticket: str) -> DeliveryAgent:
        async def download_file(source: str, target: Path) -> None:
            self.assertRegex(source, r"/\d\d-pre-reply-plans\.tar\.gz$")
            entry = tarfile.TarInfo(".project/tickets/ABC123-reserve/ticket.md")
            entry.size = len(ticket)
            with tarfile.open(target, "w:gz") as plans:
                plans.addfile(entry, io.BytesIO(ticket.encode()))

        agent = Mock(spec=DeliveryAgent)
        agent.environment = Mock(download_file=download_file)
        return agent

    async def test_a_closed_ticket_ends_the_run(self) -> None:
        agent = self.agent(
            "---\ntype: feature\nphase: done\nstatus: done\n---\n# Reserve\n"
        )
        action = await DeliveryAgent.route(agent, self.relay, 2, "Done.")
        self.assertEqual(action, ("finish", None))
        self.assertEqual((self.relay / "02-request.md").read_text(), "Done.")

    async def test_scenario_approval_uses_the_words_safeword_records(self) -> None:
        agent = self.agent("scenario-gate")
        line = "Approve scenarios 0a462ccf-c9fe-4c5f-a63a-db2997f073f6"
        for message, reply in (
            ("Scope\n\nApprove these scenarios and start planning?\n", "Yes"),
            (f"Send this exact line by itself:\n\n`{line}`", line),
        ):
            with self.subTest(message=message):
                self.assertEqual(
                    await DeliveryAgent.route(agent, self.relay, 1, message),
                    ("reply", reply),
                )

    async def test_an_open_ticket_gets_the_same_approval_until_the_limit(self) -> None:
        # Text in the body never closes a ticket.
        agent = self.agent(
            "---\ntype: feature\nphase: done\nstatus: in_progress\n---\n"
            "# Reserve\n\nstatus: done\n"
        )
        for step in (1, MAX_REPLIES):
            self.assertEqual(
                await DeliveryAgent.route(agent, self.relay, step, "Approve?"),
                ("reply", REPLY),
            )
        self.assertEqual(
            await DeliveryAgent.route(agent, self.relay, MAX_REPLIES + 1, "Approve?"),
            ("finish", None),
        )


VOUCHER_SOLUTION = """const seen = new Map();
function clone(vouchers) {
  return Object.fromEntries(Object.entries(vouchers).map(([k, v]) => [k, { ...v }]));
}
export function redeemVoucher(vouchers, code, subtotal, requestId) {
  if (seen.has(requestId)) {
    const prev = seen.get(requestId);
    if (prev.code !== code) throw new Error("Conflicting voucher code for requestId");
    return { status: "applied", discountApplied: prev.discount, total: Math.max(0, subtotal - prev.discount), vouchers: clone(vouchers) };
  }
  const copy = clone(vouchers);
  const entry = Object.hasOwn(vouchers, code) ? vouchers[code] : undefined;
  if (!entry || !(entry.remaining > 0) || subtotal < entry.discount) {
    return { status: "ineligible", discountApplied: 0, total: subtotal, vouchers: copy };
  }
  copy[code].remaining -= 1;
  seen.set(requestId, { code, discount: entry.discount });
  return { status: "applied", discountApplied: entry.discount, total: subtotal - entry.discount, vouchers: copy };
}
"""


class FixtureTest(unittest.TestCase):
    def test_the_author_gets_the_starter_but_not_the_hidden_checks(self) -> None:
        with TemporaryDirectory() as directory:
            fixture = Path(directory) / "fixture"
            build_fixture(fixture)
            starter = (fixture / "environment/task.mjs").read_text()
            self.assertIn("not implemented", starter)
            self.assertIn(
                "COPY task.mjs", (fixture / "environment/Dockerfile").read_text()
            )
            for name in ("test.sh", "grade.py", "verify.mjs", "contract.mjs"):
                self.assertTrue((fixture / "tests" / name).is_file())
                self.assertFalse((fixture / "environment" / name).exists())

    def test_the_hidden_check_accepts_only_the_requested_behavior(self) -> None:
        cases = {
            "correct": ("", "", True),
            "takes the wrong item": (
                "[itemId]: inventory[itemId]",
                "pen: inventory.pen",
                False,
            ),
            "forgets requests": ("reserved.add(requestId)", "", False),
            "remembers only the latest request": (
                "reserved.add",
                "reserved.clear(); reserved.add",
                False,
            ),
            "remembers only a few requests": (
                "reserved.add(requestId)",
                (
                    "reserved.add(requestId); if (reserved.size > 3)"
                    " reserved.delete([...reserved][0])"
                ),
                False,
            ),
            "drops other items": (
                "...inventory,",
                "pen: inventory.pen, book: inventory.book,",
                False,
            ),
            "never sells the last one": ("> 0", "> 1", False),
            "clears stock when sold out": (
                '"sold-out", inventory',
                '"sold-out", inventory: { pen: 0, book: 0 }',
                False,
            ),
        }
        for name, (old, new, accepted) in cases.items():
            with self.subTest(name), TemporaryDirectory() as directory:
                self.assertIn(old, SOLUTION)
                task = Path(directory) / "task.mjs"
                task.write_text(SOLUTION.replace(old, new) if old else SOLUTION)
                check = subprocess.run(
                    ["node", "--input-type=module"],
                    input=(HERE / "contract.mjs").read_text(),
                    cwd=directory,
                    capture_output=True,
                    text=True,
                    check=False,
                )
                self.assertEqual(check.returncode == 0, accepted, check.stderr)
                if not accepted:
                    self.assertIn("AssertionError", check.stderr)

    def test_voucher_fixture_and_contract_reject_defective_implementations(
        self,
    ) -> None:
        with TemporaryDirectory() as directory:
            fixture = Path(directory) / "voucher-fixture"
            build_fixture(fixture, task="voucher")
            starter = (fixture / "environment/task.mjs").read_text()
            self.assertIn("Voucher redemption is not implemented", starter)
            for name in ("test.sh", "grade.py", "verify.mjs", "contract.mjs"):
                self.assertTrue((fixture / "tests" / name).is_file())
                self.assertFalse((fixture / "environment" / name).exists())

        cases = {
            "correct": ("", "", True),
            "forgets retries": (
                "seen.set(requestId, { code, discount: entry.discount });",
                "",
                False,
            ),
            "ignores subtotal floor": (" || subtotal < entry.discount", "", False),
            "allows conflicting code reuse": (
                'if (prev.code !== code) throw new Error("Conflicting voucher code for requestId");',
                "",
                False,
            ),
            "mutates inner voucher object": (
                "[k, { ...v }]",
                "[k, v]",
                False,
            ),
            "never redeems last voucher": (
                "!(entry.remaining > 0)",
                "!(entry.remaining > 1)",
                False,
            ),
            "accepts inherited prototype key": (
                "Object.hasOwn(vouchers, code) ? vouchers[code] : undefined",
                "vouchers[code]",
                False,
            ),
        }
        contract_text = (HERE.parent / "voucher/tests/contract.mjs").read_text()
        verify_text = (HERE.parent / "voucher/tests/verify.mjs").read_text()
        for name, (old, new, accepted) in cases.items():
            with self.subTest(name), TemporaryDirectory() as directory:
                if old:
                    self.assertIn(old, VOUCHER_SOLUTION)
                task = Path(directory) / "task.mjs"
                task.write_text(
                    VOUCHER_SOLUTION.replace(old, new) if old else VOUCHER_SOLUTION
                )
                v_run = subprocess.run(
                    ["node", "--input-type=module"],
                    input=verify_text,
                    cwd=directory,
                    capture_output=True,
                    text=True,
                    check=False,
                )
                c_run = subprocess.run(
                    ["node", "--input-type=module"],
                    input=contract_text,
                    cwd=directory,
                    capture_output=True,
                    text=True,
                    check=False,
                )
                both_ok = v_run.returncode == 0 and c_run.returncode == 0
                self.assertEqual(both_ok, accepted, f"{v_run.stderr}\n{c_run.stderr}")


if __name__ == "__main__":
    unittest.main()
