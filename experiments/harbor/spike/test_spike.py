import json
import subprocess
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from spike.agent import REPLY, SNAPSHOT, SPIKE, answer, offers_spike, phases
from spike.run import CASES, build_fixture, seed
from spike.stop_at_plan_review import plan_review


class AnswerTest(unittest.TestCase):
    def test_accepts_one_spike_with_the_host_command(self) -> None:
        for host, command in (("claude", "/spike"), ("codex", "$safeword:spike")):
            offer = f"The risk is batch size. Run `{command}` to test it?"
            self.assertEqual(answer(offer, host, False), SPIKE[host])
            self.assertEqual(answer(offer, host, True), REPLY)

    def test_a_ruled_out_spike_is_not_an_offer(self) -> None:
        for message in (
            "Spike: not needed. The README settles it.",
            "I continued without offering `/spike`.",
            "No eligible risk, so no `/spike` this time.",
            "The spike result is VALIDATED.",
            "A `/spike` isn't needed here.",
        ):
            self.assertFalse(offers_spike(message), message)

    def test_an_offer_can_mention_the_alternative(self) -> None:
        for message in (
            "Run `/safeword:spike`, or should I plan without it?",
            "I don't know if it holds under load, so I recommend `$safeword:spike`.",
            "Do you want me to run a spike first?",
        ):
            self.assertTrue(offers_spike(message), message)

    def test_scenario_approval_comes_before_a_spike(self) -> None:
        question = "Approve these scenarios and start planning?"
        self.assertEqual(
            answer(f"`/spike` may follow.\n\n{question}", "claude", False), "Yes"
        )

    def test_no_prompt_mentions_a_spike_before_the_author_does(self) -> None:
        request = (Path(__file__).parent / "instruction.md").read_text()
        for text in (request, REPLY):
            self.assertNotRegex(text.lower(), r"spike|experiment|prototype|assumption")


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


class StopTest(unittest.TestCase):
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
