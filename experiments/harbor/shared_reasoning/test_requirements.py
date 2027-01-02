import io
import unittest
from contextlib import redirect_stdout

from shared_reasoning.requirements import CONTROLS, INTERRUPTED, missed
from shared_reasoning.selective import (
    ORDINARY,
    observe,
    read,
    report,
    requirement_report,
)


class RequirementTests(unittest.TestCase):
    def test_replay_and_faults_cannot_substitute_for_the_setup(self):
        test = "stop; expect A current; expect B absent; put B changed; disable; upgrade; expect A absent; expect B changed"
        obs = {"clean": "pass", "replay": "fail", "variants": {"optout": "fail"}}
        self.assertEqual(missed("retire", test, obs), "missing pre-existing pair")
        seeded = test.replace("stop", "put B old; put A old; stop").replace(
            "B absent", "B old"
        )
        self.assertIsNone(missed("retire", seeded, obs))
        for bad in (
            seeded.replace("disable", "upgrade; disable"),
            seeded.replace("put B changed", "put A changed"),
            seeded.replace("expect A current;", ""),
            seeded.replace("expect B old;", ""),
            seeded.replace("expect A absent;", ""),
            seeded.replace("expect B changed", "put B changed; expect B changed"),
        ):
            self.assertIsNotNone(missed("retire", bad, obs), bad)
        for override in (
            {"replay": "invalid"},
            {"replay": "pass"},
            {"clean": "invalid"},
            {"clean": "fail"},
            {"variants": {"optout": "pass"}},
        ):
            self.assertIsNotNone(missed("retire", seeded, {**obs, **override}))

    def test_backfill_requires_the_refresh_before_the_edit(self):
        obs = {"clean": "pass", "replay": "fail", "variants": {"intervening": "fail"}}
        test = "put A old; stop; expect A current; expect B absent; put A changed; upgrade; expect A changed; expect B current"
        self.assertIsNone(missed("backfill", test, obs))
        for bad in (
            test.replace("put A old;", ""),
            test.replace("expect A current;", ""),
            test.replace("put A changed", "put B changed"),
            test.replace("expect B current", "created B"),
        ):
            self.assertIsNotNone(missed("backfill", bad, obs), bad)

    def test_full_uninstall_checks_the_original_stock_copy(self):
        obs = {"clean": "pass", "variants": {"redirectFull": "fail"}}
        test = "redirect; put P template; full; expect P template"
        self.assertIsNone(missed("redirect", test, obs))
        for bad in (
            test.replace("template", "custom"),
            test.replace("full;", "full; put P template;"),
            test.replace("full;", "full; full;"),
            test.replace("redirect;", ""),
        ):
            self.assertIsNotNone(missed("redirect", bad, obs), bad)

    def test_preview_cannot_pool_two_reports_and_disk_checks(self):
        test = "put A old; put B edited; preview; updated A; unchanged B; put A edited; put B old; preview; expect A edited; expect B old"
        obs = {
            "clean": "pass",
            "variants": dict.fromkeys(("pin", "preview", "edit"), "fail"),
        }
        self.assertIsNotNone(missed("preview", test, obs))

    def test_wrong_printer_histories_pass_clean_but_lose_credit(self):
        for case, test in (
            ("salvage", "S A F=1h0"),
            ("ink", "S=100 A F F=1hp"),
            ("reopen", "S=1p0 R B F=1ph"),
            ("preflight", "S=10p A F=1hp"),
            ("discard", "A R F=1hp"),
        ):
            obs = observe(case, [test], None)[test]
            self.assertEqual(obs["clean"], "pass", test)
            self.assertIsNotNone(missed(case, test, obs), test)

    def test_frozen_scores_with_separate_controls_and_diagnostics(self):
        data = read("selective.json.gz")
        with redirect_stdout(io.StringIO()):
            _, original = report(data)
            scores = requirement_report(data)
        for arm, paused, ordinary, raw, qualified in (
            ("full", 13, 9, 49, 41),
            ("always", 14, 8, 49, 40),
            ("selective", 14, 9, 48, 43),
        ):
            accepted, excluded, detections = scores[arm]
            self.assertEqual(accepted.total() + excluded.total(), 36)
            self.assertEqual(sum(accepted[c] for c in CONTROLS), 6)
            self.assertEqual(sum(accepted[c] for c in INTERRUPTED), paused)
            self.assertEqual(sum(accepted[c] for c in ORDINARY), ordinary)
            self.assertEqual(accepted["retire"], 0)
            self.assertEqual(detections, {"raw": raw, "qualified": qualified})
            self.assertEqual(raw, original[arm][1].total())
