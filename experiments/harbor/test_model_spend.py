import json
import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Self
from unittest.mock import patch

from model_spend import codex_cost, model_spend
from resolve_comparison import (
    coding_antigravity,
    installed_grok,
    latest_codex,
    latest_grok,
    main,
)


class ComparisonModelsTests(unittest.TestCase):
    def test_latest_model_uses_visible_numeric_versions_within_family(self) -> None:
        catalog: list[dict[str, object]] = [
            {"model": "gpt-6.2-sol"},
            {"model": "gpt-6.10-sol"},
            {"model": "gpt-7.1-sol", "hidden": True},
            {"model": "gpt-7.2-luna"},
        ]
        self.assertEqual(latest_codex(catalog, "sol"), "gpt-6.10-sol")
        with self.assertRaises(ValueError):
            latest_codex(catalog, "terra")

    def test_latest_grok_uses_the_newest_base_model(self) -> None:
        self.assertEqual(
            latest_grok(["grok-4.6", "grok-4.7-build-fast", "grok-4.7", "grok-4.5"]),
            "grok-4.7",
        )
        with self.assertRaises(ValueError):
            latest_grok(["grok-4.7-build-fast"])

    def test_coding_antigravity_uses_carbon_medium_from_the_local_catalog(self) -> None:
        self.assertEqual(
            coding_antigravity(
                [
                    "gemini-pro-orchestrator-neon",
                    "claude-opus-5-5-high",
                    "gemini-4-neon-high",
                    "gemini-4-carbon-medium",
                    "gemini-4-carbon-high",
                ]
            ),
            "gemini-4-carbon-medium",
        )
        with self.assertRaises(ValueError):
            coding_antigravity(["gemini-4-neon-high", "gemini-pro-orchestrator"])

    def test_installed_grok_uses_the_locally_marked_default_model(self) -> None:
        listing = """
Default model: grok-4.6

Available models:
  - grok-4.7
  * grok-4.6 (default)
  - grok-4.5
"""
        self.assertEqual(
            installed_grok({"grok-4.7", "grok-4.6", "grok-4.5"}, listing),
            "grok-4.6",
        )
        self.assertEqual(
            installed_grok({"grok-4.7", "grok-4.7-build-fast"}, "Available models:\n"),
            "grok-4.7",
        )

    def test_a_release_check_can_use_the_codex_reviewer_safeword_ships(self) -> None:
        with TemporaryDirectory() as directory:
            output = Path(directory) / "models.json"
            arguments = ["resolve", str(output), "--codex-model", "gpt-6.1-sol"]
            with (
                patch.dict(
                    os.environ,
                    {
                        "SAFEWORD_EVAL_CODEX_REVIEW_AUTH": "auth.json",
                        # Exporting SAFEWORD_EVAL_AGY_AUTH must not contaminate
                        # Claude/Codex comparisons unless --antigravity is requested.
                        "SAFEWORD_EVAL_AGY_AUTH": "agy-auth.tar",
                    },
                    clear=False,
                ),
                patch("sys.argv", arguments),
                patch(
                    "resolve_comparison.resolve_claude",
                    return_value={"model": "claude-opus-5-5", "preflight_cost_usd": 0},
                ),
                patch(
                    "resolve_comparison.codex_catalog",
                    return_value=[{"model": "gpt-6.2-sol"}],
                ),
                patch("subprocess.check_output", return_value="1.2.3"),
            ):
                os.environ.pop("SAFEWORD_EVAL_AGY_MODEL", None)
                main()
            models = json.loads(output.read_text())["models"]
        self.assertEqual(models["codex"], "gpt-6.1-sol")
        self.assertNotIn("antigravity", models)

    def test_resolve_comparison_includes_grok_with_pinned_linux_artifacts(self) -> None:
        from intake.grok_auth import validate_grok_artifact

        amd64 = {
            "url": "https://x.ai/cli/unified/agent-host-2.0.25-linux-x86_64",
            "sha256": "a" * 64,
        }
        arm64 = {
            "url": "https://storage.googleapis.com/grok-build-public-artifacts/cli/unified/agent-host-2.0.25-linux-aarch64",
            "sha256": "b" * 64,
        }
        with TemporaryDirectory() as directory:
            output = Path(directory) / "models.json"
            arguments = ["resolve", str(output), "--grok"]
            with (
                patch.dict(
                    os.environ,
                    {"SAFEWORD_EVAL_CODEX_REVIEW_AUTH": "auth.json"},
                    clear=False,
                ),
                patch("sys.argv", arguments),
                patch(
                    "resolve_comparison.resolve_claude",
                    return_value={"model": "claude-opus-5-5", "preflight_cost_usd": 0},
                ),
                patch(
                    "resolve_comparison.codex_catalog",
                    return_value=[{"model": "gpt-6.2-sol"}],
                ),
                patch(
                    "resolve_comparison.grok_catalog",
                    return_value=(
                        {"grok-4.6", "grok-4.7", "grok-4.7-build-fast"},
                        "Default model: grok-4.6\n  * grok-4.6 (default)\n  - grok-4.7\n",
                    ),
                ),
                patch(
                    "resolve_comparison.resolve_grok_linux_release",
                    return_value={
                        "version": "2.0.25",
                        "linux_amd64": amd64,
                        "linux_arm64": arm64,
                    },
                ),
                patch("subprocess.check_output", return_value="1.2.3"),
            ):
                main()
            saved = json.loads(output.read_text())
        self.assertEqual(saved["models"]["grok"], "grok-4.6")
        self.assertEqual(saved["effort"], "medium")
        self.assertEqual(saved["versions"]["grok"], "2.0.25")
        self.assertEqual(saved["grok_release"]["linux_amd64"], amd64)
        self.assertEqual(saved["grok_release"]["linux_arm64"], arm64)
        for bad in (
            "https://evil.example/agent-host-2.0.25-linux-x86_64",
            "https://x.ai/cli/unified/../../other/agent-host-2.0.25-linux-x86_64",
        ):
            with self.assertRaises(ValueError):
                validate_grok_artifact("linux_amd64", {"url": bad, "sha256": "a" * 64})
        self.assertEqual(validate_grok_artifact("linux_amd64", amd64), amd64)

    def test_resolve_comparison_includes_antigravity_with_pinned_linux_artifacts(
        self,
    ) -> None:
        from intake.agy_auth import (
            resolve_antigravity_linux_release,
            validate_antigravity_artifact,
        )

        amd64 = {
            "url": "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.4-1/linux-x64/cli_linux_x64.tar.gz",
            "sha512": "a" * 128,
        }
        arm64 = {
            "url": "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.4-1/linux-arm/cli_linux_arm64.tar.gz",
            "sha512": "b" * 128,
        }
        with TemporaryDirectory() as directory:
            output = Path(directory) / "models.json"
            arguments = ["resolve", str(output), "--antigravity"]
            with (
                patch.dict(
                    os.environ,
                    {"SAFEWORD_EVAL_CODEX_REVIEW_AUTH": "auth.json"},
                ),
                patch("sys.argv", arguments),
                patch(
                    "resolve_comparison.resolve_claude",
                    return_value={"model": "claude-opus-5-5", "preflight_cost_usd": 0},
                ),
                patch(
                    "resolve_comparison.codex_catalog",
                    return_value=[{"model": "gpt-6.1-sol"}],
                ),
                patch(
                    "resolve_comparison.antigravity_catalog",
                    return_value=[
                        "gemini-4-neon-high",
                        "gemini-4-carbon-medium",
                    ],
                ),
                patch(
                    "resolve_comparison.resolve_antigravity_linux_release",
                    return_value={
                        "version": "1.6.4",
                        "linux_amd64": amd64,
                        "linux_arm64": arm64,
                    },
                ),
                patch("subprocess.check_output", return_value="1.6.4\n"),
            ):
                main()
            saved = json.loads(output.read_text())
        self.assertEqual(saved["models"]["antigravity"], "gemini-4-carbon-medium")
        self.assertEqual(saved["effort"], "medium")
        self.assertEqual(saved["versions"]["antigravity"], "1.6.4")
        self.assertEqual(
            saved["antigravity_release"],
            {"linux_amd64": amd64, "linux_arm64": arm64},
        )
        for bad_url in (
            "https://evil.example/agy.tar.gz",
            "https://storage.googleapis.com/antigravity-public/antigravity-cli/../../other-bucket/agy.tar.gz",
        ):
            with self.assertRaisesRegex(ValueError, "Untrusted Antigravity"):
                validate_antigravity_artifact(
                    "linux_amd64",
                    {"url": bad_url, "sha512": "a" * 128},
                )
        with self.assertRaisesRegex(ValueError, "SHA-512"):
            validate_antigravity_artifact(
                "linux_amd64", {"url": amd64["url"], "sha512": "short"}
            )

        class FakeResponse:
            def __init__(self, payload: dict[str, str]) -> None:
                self._raw = json.dumps(payload).encode("utf-8")

            def read(self) -> bytes:
                return self._raw

            def __enter__(self) -> Self:
                return self

            def __exit__(self, *args: object) -> None:
                return None

        with (
            patch(
                "intake.agy_auth.urllib.request.urlopen",
                side_effect=[
                    FakeResponse({"version": "1.6.4", **amd64}),
                    FakeResponse({"version": "1.6.5", **arm64}),
                ],
            ),
            self.assertRaisesRegex(RuntimeError, "disagree on version"),
        ):
            resolve_antigravity_linux_release()


class ModelSpendTests(unittest.TestCase):
    def setUp(self) -> None:
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "review-usage.jsonl"

    def record(self, *events: dict[str, object]) -> None:
        self.path.write_text("".join(json.dumps(event) + "\n" for event in events))

    def test_codex_reviewer_counts_cache_and_prices_each_retry_once(self) -> None:
        event = {"provider": "codex", "requested_model": "gpt-6.1-sol"}
        self.record(
            {**event, "id": "one", "started": True},
            {
                **event,
                "id": "one",
                "thread": "thread",
                "usage": {"inputTokens": 120, "outputTokens": 10},
            },
            {
                **event,
                "id": "one",
                "thread": "thread",
                "usage": {
                    "inputTokens": 1000,
                    "outputTokens": 100,
                    "cachedInputTokens": 400,
                },
            },
            {**event, "id": "two", "usage": {"input_tokens": 100, "output_tokens": 10}},
        )
        report = model_spend({"agent_result": {"cost_usd": 2}}, self.path)
        self.assertEqual(len(report["reviewer"]["calls"]), 2)
        self.assertAlmostEqual(report["reviewer"]["cost_usd"], 0.00254)
        self.assertAlmostEqual(report["total_cost_usd"], 2.00254)

    def test_claude_reviewer_preserves_reported_cost_with_codex_author(self) -> None:
        self.record(
            {
                "id": "review",
                "provider": "claude",
                "cost_usd": 0.013,
                "usage": {"output_tokens": 20},
            }
        )
        report = model_spend(
            {"agent_info": {"name": "codex"}, "agent_result": {"cost_usd": 0.75}},
            self.path,
        )
        self.assertEqual(report["author"]["agent"]["name"], "codex")
        self.assertEqual(report["reviewer"]["calls"][0]["basis"], "Claude CLI")
        self.assertEqual(report["total_cost_usd"], 0.763)

    def test_retro_counts_toward_budget_but_is_separate_from_review(self) -> None:
        self.record(
            {"id": "review", "provider": "claude", "cost_usd": 0.01},
            {
                "id": "retro",
                "provider": "codex",
                "role": "retrospective",
                "started": True,
            },
            {
                "id": "retro",
                "provider": "codex",
                "role": "retrospective",
                "cost_usd": 0.0042262,
            },
        )
        report = model_spend({"agent_result": {"cost_usd": 1}}, self.path)
        self.assertEqual(report["total_cost_usd"], 1.0142262)
        self.assertEqual(report["reviewer"]["cost_usd"], 0.01)
        self.assertEqual(report["retrospective"]["cost_usd"], 0.0042262)

    def test_missing_usage_or_pricing_leaves_combined_cost_unknown(self) -> None:
        outcome = {"agent_result": {"cost_usd": 1}}
        self.assertIsNone(model_spend(outcome, self.path)["total_cost_usd"])
        self.record()
        self.assertEqual(model_spend(outcome, self.path)["total_cost_usd"], 1)
        self.record({"id": "review", "provider": "codex", "started": True})
        self.assertIsNone(model_spend(outcome, self.path)["total_cost_usd"])
        self.assertEqual(
            codex_cost("unknown", {"input_tokens": 100, "output_tokens": 20}),
            (None, None),
        )
        self.assertEqual(
            codex_cost("gpt-6.1-sol", {"input_tokens": 300_000, "output_tokens": 20}),
            (None, None),
        )

    def test_report_prefers_the_cli_total_when_an_early_ledger_never_settled(
        self,
    ) -> None:
        self.record({"id": "review", "provider": "codex", "cost_usd": 0.67})
        author = self.path.with_name("author-spend.json")
        author.write_text(json.dumps({"cost_usd": 1.48}))
        outcome = {"agent_result": {"cost_usd": 2.34}}
        self.assertEqual(model_spend(outcome, self.path)["total_cost_usd"], 3.01)
        author.write_text(json.dumps({"cost_usd": 2.32, "settled_delta_usd": 0.8}))
        self.assertEqual(model_spend(outcome, self.path)["total_cost_usd"], 2.99)


if __name__ == "__main__":
    unittest.main()
