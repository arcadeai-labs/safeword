"""Offline wiring for four-host Harbor GEPA workflow-routing."""

from __future__ import annotations

import hashlib
import io
import json
import sys
import tarfile
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from comparison.test_comparison import four_host_snapshot
from intake.run import HOSTS, write_json

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "workflow-routing"))

HANDBOOK = """# SAFEWORD

### 2. Classify (Sizing)

SEED SIZING TEXT

### 3. Verify

Keep this suffix.
"""
CANDIDATE = "### 2. Classify (Sizing)\n\nCANDIDATE SIZING TEXT"


def handbook_tar(paths: dict[str, str]) -> bytes:
    payload = io.BytesIO()
    with tarfile.open(fileobj=payload, mode="w") as archive:
        for name, text in paths.items():
            data = text.encode()
            info = tarfile.TarInfo(name)
            info.size = len(data)
            archive.addfile(info, io.BytesIO(data))
        if "plugin/resources/SAFEWORD.md" in paths:
            handbook = paths["plugin/resources/SAFEWORD.md"].encode()
            inventory = {
                "assets": [
                    {
                        "path": "resources/SAFEWORD.md",
                        "sha256": hashlib.sha256(handbook).hexdigest(),
                    }
                ]
            }
            identity = {"inventory_sha256": "old"}
            for name, value in (
                ("plugin/inventory.json", inventory),
                ("plugin/identity.json", identity),
            ):
                data = (json.dumps(value, indent=2) + "\n").encode()
                info = tarfile.TarInfo(name)
                info.size = len(data)
                archive.addfile(info, io.BytesIO(data))
    return payload.getvalue()


FOUR_HOST_HANDBOOKS = {
    "plugin/resources/SAFEWORD.md": HANDBOOK,
    "packages/cli/codex-plugin/resources/SAFEWORD.md": HANDBOOK,
    "antigravity-plugin/templates/SAFEWORD.md": HANDBOOK,
    "grok-plugin/templates/SAFEWORD.md": HANDBOOK,
}


class GepaCliTest(unittest.TestCase):
    def test_default_host_is_claude(self) -> None:
        from gepa_pilot import parse_args

        args = parse_args(["jobs/gepa-routing/pilot"])
        self.assertEqual(args.host, "claude")
        self.assertFalse(hasattr(args, "comparison"))

    def test_non_claude_hosts_are_rejected(self) -> None:
        from gepa_pilot import parse_args

        with self.assertRaises(SystemExit):
            parse_args(["out", "--host", "agy"])
        with self.assertRaises(SystemExit):
            parse_args(["out", "--host", "grok-build"])

    def test_unknown_host_is_rejected(self) -> None:
        from gepa_pilot import parse_args

        with self.assertRaises(SystemExit):
            parse_args(["out", "--host", "cursor"])


class GepaHostHandbookTest(unittest.TestCase):
    def test_each_host_mutates_the_handbook_that_host_injects(self) -> None:
        from gepa_pilot import handbook_path

        self.assertEqual(handbook_path("claude"), "plugin/resources/SAFEWORD.md")
        self.assertEqual(
            handbook_path("codex"),
            "packages/cli/codex-plugin/resources/SAFEWORD.md",
        )
        self.assertEqual(
            handbook_path("antigravity"),
            "antigravity-plugin/templates/SAFEWORD.md",
        )
        self.assertEqual(handbook_path("grok"), "grok-plugin/templates/SAFEWORD.md")
        self.assertEqual(handbook_path("agy"), handbook_path("antigravity"))
        self.assertEqual(handbook_path("grok-build"), handbook_path("grok"))


class GepaPackTest(unittest.TestCase):
    def setUp(self) -> None:
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)

    def test_packing_rewrites_only_the_selected_host_handbook(self) -> None:
        from gepa_pilot import pack_host_bundle, read_tar_text

        source = self.root / "bundle.tar"
        source.write_bytes(handbook_tar(FOUR_HOST_HANDBOOKS))
        output = self.root / "codex.tar"
        pack_host_bundle(source, output, "codex", CANDIDATE, HANDBOOK)
        packed = read_tar_text(
            output, "packages/cli/codex-plugin/resources/SAFEWORD.md"
        )
        self.assertIn("CANDIDATE SIZING TEXT", packed)
        self.assertIn("Keep this suffix.", packed)
        self.assertEqual(
            read_tar_text(output, "plugin/resources/SAFEWORD.md"), HANDBOOK
        )
        self.assertEqual(
            read_tar_text(output, "grok-plugin/templates/SAFEWORD.md"),
            HANDBOOK,
        )

    def test_claude_packing_updates_plugin_inventory_digest(self) -> None:
        from gepa_pilot import pack_host_bundle, read_tar_text, sha

        source = self.root / "bundle.tar"
        source.write_bytes(handbook_tar(FOUR_HOST_HANDBOOKS))
        output = self.root / "claude.tar"
        pack_host_bundle(source, output, "claude", CANDIDATE, HANDBOOK)
        packed = read_tar_text(output, "plugin/resources/SAFEWORD.md")
        inventory = json.loads(read_tar_text(output, "plugin/inventory.json"))
        identity = json.loads(read_tar_text(output, "plugin/identity.json"))
        digest = sha(packed.encode())
        self.assertEqual(inventory["assets"][0]["sha256"], digest)
        self.assertEqual(
            identity["inventory_sha256"],
            sha(read_tar_text(output, "plugin/inventory.json").encode()),
        )


class GepaLaunchTest(unittest.TestCase):
    def test_non_claude_gepa_is_rejected(self) -> None:
        from gepa_pilot import require_claude_gepa

        with self.assertRaisesRegex(ValueError, "Claude"):
            require_claude_gepa("codex")


class GepaProtocolTest(unittest.TestCase):
    def test_validation_cases_are_not_the_training_cases(self) -> None:
        from gepa_pilot import split_cases

        train = split_cases("train")
        val = split_cases("val")
        held_out = split_cases("held-out")
        self.assertEqual(
            train,
            ["obvious-label", "lost-import-rows", "stale-dashboard", "seat-booking"],
        )
        self.assertEqual(val, ["shift-rounding", "parking-grace"])
        self.assertEqual(
            held_out, ["default-banner", "overlap-minutes", "library-holds"]
        )
        self.assertTrue(set(train).isdisjoint(val))
        self.assertTrue(set(val).isdisjoint(held_out))
        self.assertTrue(set(train).isdisjoint(held_out))

    def test_candidate_is_kept_only_when_held_out_workflow_improves(self) -> None:
        from gepa_pilot import keep_candidate

        baseline = [
            {
                "case": "default-banner",
                "route": "patch",
                "workflow": False,
                "correctness": True,
                "rewards": {"reward": 1.0},
                "feedback": "No confirming check.",
                "score": 0.5,
                "cost": 0.1,
            }
        ]
        improved = [{**baseline[0], "workflow": True, "score": 1.0}]
        same = [{**baseline[0]}]
        broken = [{**baseline[0], "workflow": True, "correctness": False, "score": 0.0}]
        self.assertTrue(keep_candidate(baseline, improved))
        self.assertFalse(keep_candidate(baseline, same))
        self.assertFalse(keep_candidate(baseline, broken))

    def test_reflection_omits_the_answer_key(self) -> None:
        from gepa_pilot import reflective_records

        records = reflective_records(
            [
                {
                    "case": "seat-booking",
                    "route": "feature",
                    "workflow": False,
                    "correctness": True,
                    "rewards": {"reward": 1.0},
                    "feedback": "Edited before writing scenarios.",
                    "score": 0.5,
                    "cost": 0.2,
                }
            ]
        )
        self.assertEqual(len(records), 1)
        record = records[0]
        self.assertNotIn("case", record)
        self.assertNotIn("route", record)
        self.assertEqual(record["feedback"], "Edited before writing scenarios.")
        self.assertIn("do not copy", record["constraint"].lower())
        self.assertNotIn("feature", json.dumps(record).lower())
        self.assertNotIn("seat-booking", json.dumps(record))

    def test_reflection_strips_the_expected_route_from_judge_feedback(self) -> None:
        from gepa_pilot import reflective_records

        records = reflective_records(
            [
                {
                    "case": "seat-booking",
                    "route": "feature",
                    "workflow": False,
                    "correctness": True,
                    "rewards": {"reward": 1.0},
                    "feedback": "Expected route: feature. Edited before writing scenarios.",
                    "score": 0.5,
                    "cost": 0.2,
                }
            ]
        )
        record = records[0]
        self.assertNotIn("feature", json.dumps(record).lower())
        self.assertNotIn("Expected route", record["feedback"])

    def test_reflection_strips_the_route_name_from_free_text_feedback(self) -> None:
        from gepa_pilot import reflective_records

        records = reflective_records(
            [
                {
                    "case": "seat-booking",
                    "route": "feature",
                    "workflow": False,
                    "correctness": True,
                    "rewards": {"reward": 1.0},
                    "feedback": "The feature route needs scenarios first.",
                    "score": 0.5,
                    "cost": 0.2,
                }
            ]
        )
        record = records[0]
        self.assertNotIn("feature", json.dumps(record).lower())
        self.assertNotIn("seat-booking", json.dumps(record))

    def test_reflection_strips_the_case_id_from_judge_feedback(self) -> None:
        from gepa_pilot import reflective_records

        records = reflective_records(
            [
                {
                    "case": "seat-booking",
                    "route": "feature",
                    "workflow": False,
                    "correctness": True,
                    "rewards": {"reward": 1.0},
                    "feedback": "The seat-booking trace edited files first.",
                    "score": 0.5,
                    "cost": 0.2,
                }
            ]
        )
        record = records[0]
        self.assertNotIn("seat-booking", json.dumps(record))

    def test_comparison_snapshot_is_rejected_for_claude_gepa(self) -> None:
        from gepa_pilot import Pilot

        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        snapshot = root / "comparison.json"
        write_json(snapshot, four_host_snapshot())

        with self.assertRaisesRegex(ValueError, "Claude-only"):
            Pilot(root / "run", host="claude", comparison=snapshot, revision="HEAD")

    def test_claude_gepa_reads_the_plugin_handbook_seed(self) -> None:
        from gepa_pilot import Pilot

        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        archive = handbook_tar({"plugin/resources/SAFEWORD.md": HANDBOOK})

        with patch("gepa_pilot.subprocess.check_output", return_value=archive):
            pilot = Pilot(root / "run", host="claude", revision="HEAD")

        self.assertEqual(pilot.seed, "### 2. Classify (Sizing)\n\nSEED SIZING TEXT")
        self.assertEqual(pilot.archive, archive)

    def test_cached_rollout_does_not_reuse_a_score_from_another_revision(self) -> None:
        from gepa_pilot import Pilot

        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        archive = handbook_tar({"plugin/resources/SAFEWORD.md": HANDBOOK})
        candidate = CANDIDATE

        def fake_trial(self_pilot, _candidate, _case, trial_dir, _budget):
            trial = trial_dir / "trial" / "one"
            (trial / "agent").mkdir(parents=True)
            (trial / "agent" / "01-claude.jsonl").write_text(
                json.dumps(
                    {
                        "type": "user",
                        "message": {
                            "content": [
                                {
                                    "type": "tool_result",
                                    "content": "ok",
                                }
                            ]
                        },
                    }
                )
                + "\n"
            )
            result = trial / "result.json"
            result.write_text(
                json.dumps(
                    {
                        "verifier_result": {"rewards": {"reward": 1}},
                        "agent_result": {"cost_usd": 0.1},
                    }
                )
            )
            return result

        with (
            patch("gepa_pilot.subprocess.check_output", return_value=archive),
            patch("gepa_pilot.resolve_revision", side_effect=lambda revision: revision),
        ):
            first = Pilot(root / "run", host="claude", revision="rev-a")
            second = Pilot(root / "run", host="claude", revision="rev-b")

        with (
            patch.object(Pilot, "_legacy_claude_trial", fake_trial),
            patch.object(
                Pilot,
                "complete",
                side_effect=[
                    '{"pass": true, "reason": "rev-a trace"}',
                    '{"pass": false, "reason": "rev-b trace"}',
                ],
            ),
        ):
            first_score = first.rollout(candidate, "obvious-label", "train")
            second_score = second.rollout(candidate, "obvious-label", "train")

        self.assertEqual(first_score["feedback"], "rev-a trace")
        self.assertEqual(second_score["feedback"], "rev-b trace")

    def test_head_cache_follows_the_commit_head_resolves_to(self) -> None:
        from gepa_pilot import Pilot

        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        archive = handbook_tar({"plugin/resources/SAFEWORD.md": HANDBOOK})
        commits = iter(("a" * 40, "b" * 40))

        def fake_trial(self_pilot, _candidate, _case, trial_dir, _budget):
            trial = trial_dir / "trial" / "one"
            (trial / "agent").mkdir(parents=True)
            (trial / "agent" / "01-claude.jsonl").write_text(
                json.dumps(
                    {
                        "type": "user",
                        "message": {"content": [{"type": "tool_result", "content": "ok"}]},
                    }
                )
                + "\n"
            )
            result = trial / "result.json"
            result.write_text(
                json.dumps(
                    {
                        "verifier_result": {"rewards": {"reward": 1}},
                        "agent_result": {"cost_usd": 0.1},
                    }
                )
            )
            return result

        with (
            patch("gepa_pilot.subprocess.check_output", return_value=archive),
            patch("gepa_pilot.resolve_revision", side_effect=lambda _revision: next(commits)),
        ):
            first = Pilot(root / "run", host="claude", revision="HEAD")
            second = Pilot(root / "run", host="claude", revision="HEAD")

        with (
            patch.object(Pilot, "_legacy_claude_trial", fake_trial),
            patch.object(
                Pilot,
                "complete",
                side_effect=[
                    '{"pass": true, "reason": "first head"}',
                    '{"pass": false, "reason": "second head"}',
                ],
            ),
        ):
            first_score = first.rollout(CANDIDATE, "obvious-label", "train")
            second_score = second.rollout(CANDIDATE, "obvious-label", "train")

        self.assertEqual(first_score["feedback"], "first head")
        self.assertEqual(second_score["feedback"], "second head")

    def test_out_of_section_candidate_is_rejected(self) -> None:
        from gepa_pilot import pack_host_bundle

        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        source = root / "bundle.tar"
        source.write_bytes(handbook_tar(FOUR_HOST_HANDBOOKS))
        with self.assertRaisesRegex(ValueError, "sizing"):
            pack_host_bundle(
                source,
                root / "claude.tar",
                "claude",
                CANDIDATE + "\n\n### 3. Verify\n\nRewritten verify section.",
                HANDBOOK,
            )

    def test_candidate_without_the_sizing_heading_is_rejected(self) -> None:
        from gepa_pilot import pack_host_bundle

        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        source = root / "bundle.tar"
        source.write_bytes(handbook_tar(FOUR_HOST_HANDBOOKS))
        with self.assertRaisesRegex(ValueError, "sizing"):
            pack_host_bundle(
                source,
                root / "claude.tar",
                "claude",
                "Classify work by size before coding.",
                HANDBOOK,
            )


class GepaTraceTest(unittest.TestCase):
    def setUp(self) -> None:
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.trial = Path(directory.name)
        (self.trial / "agent").mkdir()

    def test_claude_legacy_trace_is_used_when_present(self) -> None:
        from gepa_pilot import host_trace

        legacy = self.trial / "agent" / "claude-code.txt"
        legacy.write_text("{}\n")
        self.assertEqual(host_trace(self.trial, "claude"), legacy)

    def test_each_host_reads_its_harbor_jsonl_trace(self) -> None:
        from gepa_pilot import host_trace

        for host in HOSTS:
            with self.subTest(host=host):
                path = self.trial / "agent" / f"01-{host}.jsonl"
                path.write_text("{}\n")
                self.assertEqual(host_trace(self.trial, host), path)
                path.unlink()

    def test_codex_grading_does_not_require_claude_code_txt(self) -> None:
        from gepa_pilot import host_trace, trace_evidence

        trace = self.trial / "agent" / "01-codex.jsonl"
        trace.write_text(
            json.dumps(
                {
                    "type": "item.completed",
                    "item": {
                        "type": "command_execution",
                        "command": "npm test",
                        "aggregated_output": "fail",
                    },
                }
            )
            + "\n"
        )
        selected = host_trace(self.trial, "codex")
        evidence = trace_evidence(selected, "codex")
        self.assertEqual(selected, trace)
        self.assertTrue(evidence)
        self.assertFalse((self.trial / "agent" / "claude-code.txt").exists())
