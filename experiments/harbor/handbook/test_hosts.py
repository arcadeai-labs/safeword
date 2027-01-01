"""Handbook Harbor evals run on every host present in the comparison snapshot."""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

from intake.run import HOSTS


class HandbookHostTest(unittest.TestCase):
    def test_intake_and_probes_cover_all_four_hosts(self) -> None:
        from handbook.intake import hosts_for as intake_hosts
        from handbook.probes import hosts_for as probe_hosts

        snapshot = {
            "models": {
                "claude": "claude-opus-5-6",
                "codex": "gpt-6.2-sol",
                "antigravity": "gemini-4-carbon-medium",
                "grok": "grok-4.6",
            }
        }
        self.assertEqual(intake_hosts(snapshot), HOSTS)
        self.assertEqual(probe_hosts(snapshot), HOSTS)

    def test_two_host_snapshots_keep_claude_and_codex(self) -> None:
        from handbook.probes import hosts_for

        self.assertEqual(
            hosts_for({"models": {"claude": "opus", "codex": "sol"}}),
            ("claude", "codex"),
        )


class HandbookProbeCommandTest(unittest.TestCase):
    def test_each_host_probe_invokes_its_cli_at_medium_effort(self) -> None:
        from handbook.probes import run

        snapshot = {
            "models": {
                "claude": "claude-opus-5-6",
                "codex": "gpt-6.2-sol",
                "antigravity": "gemini-4-carbon-medium",
                "grok": "grok-4.6",
            },
            "effort": "medium",
        }
        expected = {
            "claude": ("claude", "--effort", "medium", "supervise-claude.mjs"),
            "codex": ("codex", "--effort", "medium", "supervise-codex.mjs"),
            "antigravity": (
                "agy",
                "--effort",
                "medium",
                "supervise-antigravity.mjs",
            ),
            "grok": ("grok", "--reasoning-effort", "medium", "supervise-grok.mjs"),
        }
        with TemporaryDirectory() as directory:
            root = Path(directory)
            comparison = root / "comparison.json"
            comparison.write_text(json.dumps(snapshot))
            agy_auth = root / "agy-auth.tar"
            grok_auth = root / "grok-auth.json"
            agy_auth.write_text("agy")
            grok_auth.write_text("grok")
            for host in HOSTS:
                with self.subTest(host=host):
                    captured: list[list[str]] = []

                    real_run = subprocess.run

                    def fake_run(
                        command, captured=captured, real_run=real_run, **kwargs
                    ):
                        if command and command[0] == "docker":
                            captured.append(list(command))
                            return SimpleNamespace(returncode=0, stdout="", stderr="")
                        return real_run(command, **kwargs)

                    args = argparse.Namespace(
                        out=root / host,
                        comparison=comparison,
                        image="handbook-probe:test",
                    )
                    with (
                        patch.dict(
                            os.environ,
                            {
                                "CLAUDE_CODE_OAUTH_TOKEN": "token",
                                "SAFEWORD_EVAL_AGY_AUTH": str(agy_auth),
                                "SAFEWORD_EVAL_GROK_AUTH": str(grok_auth),
                            },
                        ),
                        patch("handbook.probes.subprocess.run", side_effect=fake_run),
                    ):
                        run(args, "base", "HEAD", host, "design")
                    self.assertEqual(len(captured), 1)
                    command = " ".join(captured[0])
                    binary, flag, effort, supervisor = expected[host]
                    self.assertIn(binary, command)
                    self.assertIn(flag, command)
                    self.assertIn(effort, command)
                    self.assertIn(supervisor, command)
                    self.assertIn(snapshot["models"][host], command)
                    if host == "antigravity":
                        self.assertIn("run-agy.sh", command)
                        self.assertIn("/root/intake-agy", command)

    def test_probe_auth_paths_expand_home_and_require_the_file(self) -> None:
        from handbook.probes import probe_launch

        with TemporaryDirectory() as directory:
            home = Path(directory)
            agy = home / "agy-auth.tar"
            grok = home / "grok-auth.json"
            agy.write_text("agy")
            grok.write_text("grok")
            with patch.dict(
                os.environ,
                {
                    "HOME": str(home),
                    "SAFEWORD_EVAL_AGY_AUTH": "~/agy-auth.tar",
                    "SAFEWORD_EVAL_GROK_AUTH": "~/grok-auth.json",
                },
            ):
                agy_mounts, _, _ = probe_launch(
                    "antigravity", "gemini-4-carbon-medium", "medium", "Go"
                )
                grok_mounts, _, _ = probe_launch("grok", "grok-4.6", "medium", "Go")
            self.assertIn(f"{agy.resolve()}:/login/agy-auth.tar:ro", agy_mounts)
            self.assertIn(f"{grok.resolve()}:/login/grok-auth.json:ro", grok_mounts)

            with (
                patch.dict(
                    os.environ,
                    {
                        "HOME": str(home),
                        "SAFEWORD_EVAL_AGY_AUTH": "~/missing-agy.tar",
                        "SAFEWORD_EVAL_GROK_AUTH": "~/missing-grok.json",
                    },
                ),
                self.assertRaises(FileNotFoundError),
            ):
                probe_launch("antigravity", "gemini-4-carbon-medium", "medium", "Go")
            with (
                patch.dict(
                    os.environ,
                    {
                        "HOME": str(home),
                        "SAFEWORD_EVAL_GROK_AUTH": "~/missing-grok.json",
                    },
                ),
                self.assertRaises(FileNotFoundError),
            ):
                probe_launch("grok", "grok-4.6", "medium", "Go")
