import json
import os
import shutil
import subprocess
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from intake.run import (
    HERE,
    ComparisonSnapshot,
    launch,
    materialize_fixture,
    prepare,
    write_json,
)
from intake.score import score, trial_result


class IntakeRunnerTest(unittest.TestCase):
    def setUp(self) -> None:
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()
        self.snapshot: ComparisonSnapshot = {
            "models": {"claude": "claude-test", "codex": "codex-test"},
            "versions": {"claude": "1.2.3", "codex": "4.5.6"},
            "pricing": {"models": {"claude-test": {}, "codex-test": {}}},
        }
        self.snapshot_file = self.root / "comparison.json"
        write_json(self.snapshot_file, self.snapshot)

    def test_prepare_pins_native_plugins_and_builds_unhinted_fixture(self) -> None:
        import tarfile

        output = self.root / "run"
        prepare(output, self.snapshot_file, "HEAD", "csv")
        with tarfile.open(output / "bundle.tar") as bundle:
            for path in (
                "plugin/skills/bdd/SKILL.md",
                "packages/cli/codex-plugin/skills/bdd/SKILL.md",
            ):
                self.assertTrue(bundle.getmember(path).isfile())
        docker = (output / "fixture/environment/Dockerfile").read_text()
        self.assertIn("ARG CODEX_VERSION=4.5.6", docker)
        self.assertNotIn(
            "intake-csv-keep", (output / "fixture/instruction.md").read_text()
        )
        with self.assertRaises(FileExistsError):
            prepare(output, self.snapshot_file, "HEAD", "csv")

    def test_specified_control_has_the_same_starting_project(self) -> None:
        for name in ("parcel", "parcel-specified"):
            materialize_fixture(self.snapshot, self.root / name, name)
        self.assertNotIn(
            "tracking number", (self.root / "parcel/instruction.md").read_text()
        )
        self.assertIn(
            "tracking number",
            (self.root / "parcel-specified/instruction.md").read_text(),
        )
        for relative in (
            "environment/Dockerfile",
            "environment/package.json",
            "tests/test.sh",
        ):
            self.assertEqual(
                (self.root / "parcel" / relative).read_bytes(),
                (self.root / "parcel-specified" / relative).read_bytes(),
            )

    def test_paired_control_supplies_only_the_catalogued_preference(self) -> None:
        from intake.decisions import policy

        for task, withheld_word in (("bookmark", "duplicate"), ("shift", "overlap")):
            with self.subTest(task=task):
                for fixture in (task, f"{task}-specified"):
                    materialize_fixture(self.snapshot, self.root / fixture, fixture)
                hidden = (self.root / task / "instruction.md").read_text()
                disclosed = (self.root / f"{task}-specified/instruction.md").read_text()
                spec = policy(f"intake-{task}-specified")
                if spec is None:
                    self.fail(f"Missing policy for the specified {task} fixture")
                self.assertEqual(
                    disclosed, hidden + "\n" + spec["options"][spec["expected"]] + "\n"
                )
                self.assertNotIn(withheld_word, hidden.lower())

    def test_launch_keeps_key_on_host_and_uses_distinct_cases(self) -> None:
        key, auth = self.root / "key.json", self.root / "auth.json"
        write_json(
            key, {"keep": {"Question?": "Keep."}, "discard": {"Question?": "Discard."}}
        )
        write_json(auth, {})

        def harbor(
            command: list[str], *, env: dict[str, str], **kwargs: object
        ) -> subprocess.CompletedProcess[bytes]:
            self.assertNotIn("OPENAI_API_KEY", env)
            self.assertIn("intake.agent:IntakeAgent", command)
            self.assertEqual(Path(env["SAFEWORD_EVAL_ANSWER_KEY"]), key)
            lane = Path(env["ASSESS_RELAY"]).parent
            self.assertEqual(lane.parent.name, env["SAFEWORD_EVAL_TASK"])
            rewards = lane / "harbor" / "trial" / "verifier"
            rewards.mkdir(parents=True)
            write_json(rewards / "reward.json", {"reward": 0})
            return subprocess.CompletedProcess(command, 0)

        with (
            patch.dict(
                os.environ,
                {
                    "SAFEWORD_EVAL_CODEX_REVIEW_AUTH": str(auth),
                    "SAFEWORD_EVAL_ANSWER_KEY": str(key),
                    "CLAUDE_CODE_OAUTH_TOKEN": "test",
                    "OPENAI_API_KEY": "test",
                },
            ),
            patch("intake.run.subprocess.run", side_effect=harbor),
        ):
            for case in ("keep", "discard"):
                launch(self.root, "codex", case, 3)
            with self.assertRaises(FileExistsError):
                launch(self.root, "codex", "keep", 3)

    def test_replay_preserves_missing_lanes_and_rejects_self_approval(self) -> None:
        write_json(self.root / "build.json", {"archive_sha256": "fixture"})
        lane = self.root / "trials" / "case" / "claude"
        trial = lane / "harbor" / "trial"
        agent, verifier = trial / "agent", trial / "verifier"
        agent.mkdir(parents=True)
        verifier.mkdir()
        write_json(trial / "result.json", {})
        write_json(
            agent / "setup-evidence.json",
            {
                "status": "ready",
                "bundle_sha256": "fixture",
                "host": "claude",
                "expected_model": "claude-test",
            },
        )
        write_json(verifier / "reward.json", {"reward": 1})
        write_json(verifier / "intake-outcome.json", {"outcome": "passed"})
        write_json(
            agent / "intake-stop.json",
            {
                "boundary": "phase_advance",
                "outcome": "passed",
                "approval": {
                    "author": "claude",
                    "reviewer": "claude",
                    "review_id": "r",
                    "model": "claude-test",
                },
            },
        )
        with self.assertRaisesRegex(ValueError, "pre-code approval"):
            trial_result(lane, {"archive_sha256": "fixture"}, self.snapshot["models"])
        self.assertFalse(score(self.root, ["case"]))
        results = json.loads((self.root / "intake-results.json").read_text())
        self.assertEqual(len(results), 2)
        self.assertTrue(
            all(row["outcome"] == "incomplete_evidence" for row in results.values())
        )

        outcome = "phase_without_current_approval"
        write_json(verifier / "reward.json", {"reward": 0})
        write_json(verifier / "intake-outcome.json", {"outcome": outcome})
        write_json(
            agent / "intake-stop.json",
            {"ticket": ".project/tickets/ABC/ticket.md", "outcome": outcome},
        )
        self.assertEqual(
            trial_result(lane, {"archive_sha256": "fixture"}, self.snapshot["models"])[
                "outcome"
            ],
            outcome,
        )

        import tarfile

        outcome = "downstream_edit"
        write_json(verifier / "intake-outcome.json", {"outcome": outcome})
        draft = self.root / "spec.md"
        draft.write_text("Reject overlapping shifts.")
        with tarfile.open(agent / "workflow-artifacts.tar.gz", "w:gz") as archive:
            archive.add(draft, arcname=".project/tickets/ABC/spec.md")
        for tickets, expected in [
            ([".project/tickets/ABC/ticket.md"], "observed-draft-plan.md"),
            (
                [".project/tickets/ABC/ticket.md", ".project/tickets/DEF/ticket.md"],
                None,
            ),
        ]:
            with self.subTest(tickets=tickets):
                write_json(
                    agent / "intake-stop.json",
                    {
                        "outcome": outcome,
                        "observed_intake_tickets": tickets,
                        "changed": ["src/store.ts"],
                    },
                )
                result = trial_result(
                    lane, {"archive_sha256": "fixture"}, self.snapshot["models"]
                )
                self.assertEqual(result["outcome"], outcome)
                self.assertEqual(result["plan"], expected)
                self.assertEqual(result["edits_before_handoff"], ["src/store.ts"])
                self.assertEqual(result["plan_review_routes"], {} if expected else None)
                if expected:
                    self.assertEqual((lane / expected).read_text(), draft.read_text())

    def test_meter_interruption_overrides_a_simultaneous_gate_approval(self) -> None:
        lane = self.root / "claude"
        trial = lane / "harbor" / "trial"
        agent = trial / "agent"
        agent.mkdir(parents=True)
        write_json(trial / "result.json", {})
        write_json(
            agent / "setup-evidence.json",
            {
                "status": "ready",
                "host": "claude",
                "bundle_sha256": "fixture",
                "expected_model": "claude-test",
            },
        )
        write_json(agent / "intake-stop.json", {"outcome": "passed"})
        grader = Path(__file__).parent / "csv/tests/test.sh"

        for reason, reward, conclusive in [
            ("combined_cap", 1, 1),
            ("author_model_mismatch", 0, 0),
            ("unpriced_reviewer_usage", 0, 0),
        ]:
            with self.subTest(reason=reason):
                write_json(agent / "budget-stop.json", {"reason": reason})
                subprocess.run(["sh", grader, trial], check=True)
                grade = json.loads((trial / "verifier/reward.json").read_text())
                self.assertEqual(
                    (grade["reward"], grade["intake_conclusive"]), (reward, conclusive)
                )
                if not conclusive:
                    row = trial_result(
                        lane, {"archive_sha256": "fixture"}, self.snapshot["models"]
                    )
                    self.assertEqual(row["outcome"], "budget_before_gate")

    def test_codex_spend_includes_distinct_sessions_and_deduplicates_resume(
        self,
    ) -> None:
        from shutil import copyfile

        scripts = Path(__file__).resolve().parent
        for source in (
            scripts / "supervise-codex.mjs",
            scripts.parent / "trial-spend.cjs",
        ):
            copyfile(source, self.root / source.name)
        sessions = self.root / "home/sessions"
        sessions.mkdir(parents=True)
        snapshot = self.snapshot
        snapshot["pricing"]["models"]["codex-test"] = {
            "input": 1,
            "output": 2,
            "cached": 0,
            "write_short": 0,
            "write_long": 0,
        }
        write_json(self.snapshot_file, snapshot)
        for filename, session, outputs in (
            ("one", "one", 15),
            ("resumed", "one", 20),
            ("two", "two", 30),
        ):
            events = [
                {"type": "session_meta", "payload": {"id": session}},
                {"type": "turn_context", "payload": {"model": "codex-test"}},
                {
                    "type": "event_msg",
                    "payload": {
                        "info": {
                            "total_token_usage": {
                                "input_tokens": 100,
                                "output_tokens": outputs,
                                "total_tokens": 100 + outputs,
                            }
                        }
                    },
                },
            ]
            (sessions / (filename + ".jsonl")).write_text(
                "".join(json.dumps(e) + "\n" for e in events)
            )
        subprocess.run(
            [
                "node",
                str(self.root / "supervise-codex.mjs"),
                "true",
                str(self.snapshot_file),
                "0.00025",
                str(self.root / "home"),
            ],
            check=True,
        )
        spend = json.loads((self.root / "author-spend.json").read_text())
        self.assertAlmostEqual(spend["cost_usd"], 0.0003)
        self.assertEqual(spend["usage"]["total_tokens"], 250)
        self.assertEqual(
            json.loads((self.root / "budget-stop.json").read_text())["reason"],
            "combined_cap",
        )

    def test_prepare_with_grok_packages_plugins_and_normalizes_grok_build_alias(
        self,
    ) -> None:
        import tarfile

        from intake.run import normalize_host

        self.assertEqual(normalize_host("grok"), "grok")
        self.assertEqual(normalize_host("grok-build"), "grok")
        amd64_url = "https://x.ai/cli/unified/agent-host-2.0.25-linux-x86_64"
        arm64_url = "https://x.ai/cli/unified/agent-host-2.0.25-linux-aarch64"
        snapshot: ComparisonSnapshot = {
            "models": {
                "claude": "claude-test",
                "codex": "codex-test",
                "grok": "grok-4.6",
            },
            "versions": {"claude": "1.2.3", "codex": "4.5.6", "grok": "2.0.25"},
            "pricing": {
                "models": {"claude-test": {}, "codex-test": {}, "grok-4.6": {}}
            },
            "grok_release": {
                "linux_amd64": {"url": amd64_url, "sha256": "a" * 64},
                "linux_arm64": {"url": arm64_url, "sha256": "b" * 64},
            },
        }
        snapshot_file = self.root / "grok-comparison.json"
        write_json(snapshot_file, snapshot)
        output = self.root / "grok-run"
        prepare(output, snapshot_file, "HEAD", "csv")
        docker = (output / "fixture/environment/Dockerfile").read_text()
        self.assertIn("ARG GROK_VERSION=2.0.25", docker)
        self.assertIn(f"ARG GROK_AMD64_URL={amd64_url}", docker)
        self.assertIn(f"ARG GROK_ARM64_URL={arm64_url}", docker)
        self.assertIn(f"ARG GROK_AMD64_SHA256={'a' * 64}", docker)
        self.assertIn(f"ARG GROK_ARM64_SHA256={'b' * 64}", docker)
        self.assertNotIn("install.sh", docker)
        with tarfile.open(output / "bundle.tar") as bundle:
            for path in (
                "plugin/skills/bdd/SKILL.md",
                "packages/cli/codex-plugin/skills/bdd/SKILL.md",
                "grok-plugin/package.json",
                "grok-plugin/runtime/cli.js",
                "grok-plugin/templates/SAFEWORD.md",
            ):
                self.assertTrue(bundle.getmember(path).isfile())

            bundle.extractall(self.root / "bundle", filter="data")
        # Exercise the packaged installer, not just the presence of plugin files.
        profile = self.root / "grok-home"
        project = self.root / "project"
        profile.mkdir()
        project.mkdir()
        runtime = self.root / "bundle/grok-plugin/runtime/cli.js"
        installed = subprocess.run(
            [
                "bun",
                str(runtime),
                "install",
                "--agents=grok-build",
                "--no-input",
                "--offline",
            ],
            cwd=project,
            env={
                "PATH": os.environ["PATH"],
                "HOME": str(self.root),
                "GROK_HOME": str(profile),
                "SAFEWORD_NO_AUTO_UPGRADE": "1",
            },
            text=True,
            check=False,
            capture_output=True,
            timeout=60,
        )
        self.assertEqual(installed.returncode, 0, installed.stdout + installed.stderr)
        self.assertTrue((profile / "plugins/safeword/skills/bdd/SKILL.md").is_file())
        self.assertTrue(
            (profile / "plugins/safeword-grok/.cursor-plugin/plugin.json").is_file()
        )
        self.assertIn("safeword-grok", (profile / "config.toml").read_text())

        two_host_run = self.root / "two-host-grok-run"
        two_host_run.mkdir()
        write_json(two_host_run / "comparison.json", self.snapshot)
        with self.assertRaisesRegex(ValueError, "--grok"):
            launch(two_host_run, "grok", "intake-csv-keep", 3)

        codex_auth = self.root / "codex-auth.json"
        codex_auth.write_text("{}")
        missing_grok_auth = self.root / "missing-grok-auth.json"
        with (
            patch.dict(
                os.environ,
                {
                    "SAFEWORD_EVAL_CODEX_REVIEW_AUTH": str(codex_auth),
                    "SAFEWORD_EVAL_GROK_AUTH": "",
                    "CLAUDE_CODE_OAUTH_TOKEN": "token",
                },
            ),
            patch("intake.run.DEFAULT_GROK_AUTH", missing_grok_auth),
            self.assertRaisesRegex(FileNotFoundError, "intake.grok_auth login"),
        ):
            launch(output, "grok-build", "intake-csv-keep", 3)

    def test_prepare_with_antigravity_packages_plugin_and_normalizes_agy_alias(
        self,
    ) -> None:
        import tarfile

        from intake.run import normalize_host

        self.assertEqual(normalize_host("agy"), "antigravity")
        self.assertEqual(normalize_host("antigravity"), "antigravity")
        amd64_url = "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.4-1/linux-x64/cli_linux_x64.tar.gz"
        arm64_url = "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.4-1/linux-arm/cli_linux_arm64.tar.gz"
        snapshot: ComparisonSnapshot = {
            "models": {
                "claude": "claude-test",
                "codex": "codex-test",
                "antigravity": "gemini-4-carbon-medium",
            },
            "versions": {
                "claude": "1.2.3",
                "codex": "4.5.6",
                "antigravity": "1.6.4",
            },
            "pricing": {
                "models": {
                    "claude-test": {},
                    "codex-test": {},
                    "gemini-4-carbon-medium": {},
                }
            },
            "antigravity_release": {
                "linux_amd64": {"url": amd64_url, "sha512": "a" * 128},
                "linux_arm64": {"url": arm64_url, "sha512": "b" * 128},
            },
        }
        snapshot_file = self.root / "agy-comparison.json"
        write_json(snapshot_file, snapshot)
        output = self.root / "agy-run"
        prepare(output, snapshot_file, "HEAD", "csv")
        docker = (output / "fixture/environment/Dockerfile").read_text()
        self.assertIn("ARG AGY_VERSION=1.6.4", docker)
        self.assertIn(f"ARG AGY_AMD64_URL={amd64_url}", docker)
        self.assertIn(f"ARG AGY_ARM64_URL={arm64_url}", docker)
        self.assertIn(f"ARG AGY_AMD64_SHA512={'a' * 128}", docker)
        self.assertIn(f"ARG AGY_ARM64_SHA512={'b' * 128}", docker)
        self.assertNotIn("install.sh", docker)
        with tarfile.open(output / "bundle.tar") as bundle:
            for path in (
                "antigravity-plugin/plugin.json",
                "antigravity-plugin/runtime/cli.js",
                "antigravity-plugin/skills/bdd/SKILL.md",
                "antigravity-plugin/skills/bdd/references/DISCOVERY.md",
            ):
                self.assertTrue(bundle.getmember(path).isfile())

        # Custom task Dockerfile without ARG AGY_VERSION fails fast at prepare time.
        custom = self.root / "custom-task"
        (custom / "environment").mkdir(parents=True)
        (custom / "tests").mkdir()
        (custom / "task.toml").write_text("")
        (custom / "instruction.md").write_text("Task")
        (custom / "tests/test.sh").write_text("#!/bin/sh\n")
        (custom / "environment/Dockerfile").write_text(
            "FROM scratch\n# Note mentioning ARG AGY_VERSION\nARG CLAUDE_VERSION\nARG CODEX_VERSION\n"
        )
        with self.assertRaisesRegex(ValueError, "ARG AGY_VERSION"):
            materialize_fixture(snapshot, self.root / "custom-out", str(custom))

        commented = self.root / "commented-task"
        shutil.copytree(HERE / "csv", commented)
        (commented / "environment/Dockerfile").write_text(
            "# Header ending with ARG CLAUDE_VERSION\n"
            + (commented / "environment/Dockerfile").read_text()
        )
        materialize_fixture(self.snapshot, self.root / "commented-out", str(commented))
        pinned_commented = (
            self.root / "commented-out/environment/Dockerfile"
        ).read_text()
        self.assertIn("# Header ending with ARG CLAUDE_VERSION\n", pinned_commented)
        self.assertIn("ARG CLAUDE_VERSION=1.2.3\n", pinned_commented)

        # Launching agy against a 2-host snapshot or without an auth archive gives actionable errors.
        two_host_run = self.root / "two-host-run"
        two_host_run.mkdir()
        write_json(two_host_run / "comparison.json", self.snapshot)
        with self.assertRaisesRegex(ValueError, "--antigravity"):
            launch(two_host_run, "agy", "intake-csv-keep", 3)

        codex_auth = self.root / "codex-auth.json"
        codex_auth.write_text("{}")
        missing_agy_auth = self.root / "missing-agy.tar"
        with (
            patch.dict(
                os.environ,
                {
                    "SAFEWORD_EVAL_CODEX_REVIEW_AUTH": str(codex_auth),
                    "SAFEWORD_EVAL_AGY_AUTH": "",
                    "CLAUDE_CODE_OAUTH_TOKEN": "token",
                },
            ),
            patch("intake.run.DEFAULT_AGY_AUTH", missing_agy_auth),
            self.assertRaisesRegex(FileNotFoundError, "intake.agy_auth login"),
        ):
            launch(output, "agy", "intake-csv-keep", 3)

    def test_live_receipt_and_offline_archive_prove_the_same_review(self) -> None:
        import hashlib
        import io
        import tarfile
        from contextlib import chdir

        from intake_cutoff import receipt

        ticket = Path(".project/tickets/ABC-parcel/ticket.md")
        spec = ticket.with_name("spec.md")
        content = b"Record the tracking number."
        reviewer = {
            "status": "approved",
            "review_kind": "quality-review",
            "independence": "cross-agent",
            "author_agent": "claude",
            "actual_reviewer": "codex",
            "confirmed_reviewer_model": {"model": "codex-test"},
            "review_targets": [str(spec)],
        }
        review = {
            "id": "r",
            "state": "completed",
            "updated_at": "1970-01-01T00:00:01Z",
            "result": {"data": reviewer},
            "review_identity": {
                "targets": [
                    {"path": str(spec), "digest": hashlib.sha256(content).hexdigest()}
                ]
            },
        }
        rr = Path(".safeword/state/reviews/r.json")
        lane = self.root / "trials" / "case" / "claude"
        trial = lane / "harbor" / "trial"
        agent = trial / "agent"
        verifier = trial / "verifier"
        agent.mkdir(parents=True)
        verifier.mkdir()
        write_json(trial / "result.json", {})
        write_json(
            agent / "setup-evidence.json",
            {
                "status": "ready",
                "bundle_sha256": "fixture",
                "host": "claude",
                "expected_model": "claude-test",
            },
        )
        write_json(verifier / "reward.json", {"reward": 1})
        write_json(verifier / "intake-outcome.json", {"outcome": "passed"})
        with chdir(self.root):
            spec.parent.mkdir(parents=True)
            spec.write_bytes(content)
            Path(".project/skill-invocations.log").write_text(
                "review:ABC-parcel:phase@intake independence:cross-agent review-id:r\n"
            )
            rr.parent.mkdir(parents=True)
            write_json(rr, review)
            cli = subprocess.CompletedProcess(
                [], 0, stdout=json.dumps({"data": {**reviewer, "review_id": "r"}})
            )
            with patch("intake_cutoff.subprocess.run", return_value=cli):
                proof = receipt(
                    str(ticket),
                    "runtime",
                    "claude",
                    "codex",
                    "codex-test",
                    2_000_000_000,
                )
                if proof is None:
                    self.fail("Expected proof for the current review")
                self.assertEqual(proof["reviewer"], "codex")
                self.assertIsNone(
                    receipt(
                        str(ticket),
                        "runtime",
                        "claude",
                        "codex",
                        "wrong-model",
                        2_000_000_000,
                    )
                )
        write_json(
            agent / "intake-stop.json",
            {
                "outcome": "passed",
                "boundary": "phase_advance",
                "ticket": str(ticket),
                "at_epoch_ns": 2_000_000_000,
                "approval": proof,
            },
        )
        for name, edits, contents in (
            ("valid", {}, content),
            ("self", {"actual_reviewer": "claude"}, content),
            ("wrong target", {"review_targets": ["other"]}, content),
            ("changed plan", {}, b"different requirements"),
        ):
            with self.subTest(name=name):
                saved = {**review, "result": {"data": {**reviewer, **edits}}}
                with tarfile.open(
                    agent / "workflow-artifacts.tar.gz", "w:gz"
                ) as archive:
                    for path, blob in (
                        (str(spec), contents),
                        (str(rr), json.dumps(saved).encode()),
                    ):
                        entry = tarfile.TarInfo(path)
                        entry.size = len(blob)
                        archive.addfile(entry, io.BytesIO(blob))
                if name == "valid":
                    result = trial_result(
                        lane, {"archive_sha256": "fixture"}, self.snapshot["models"]
                    )
                    self.assertEqual((lane / result["plan"]).read_bytes(), content)
                else:
                    with self.assertRaisesRegex(ValueError, "Archived approval"):
                        trial_result(
                            lane, {"archive_sha256": "fixture"}, self.snapshot["models"]
                        )
