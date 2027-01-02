import io
import unittest
from contextlib import redirect_stdout

from formal_bench.prepare import sha

from shared_reasoning.order import (
    failed_before_invalid_step,
    hits,
    pause,
    pause_report,
    report,
    uninterrupted,
    validate,
)
from shared_reasoning.order_cases import CASES, PLANNER, PRINT, simulate
from shared_reasoning.run_order import PAUSE, REMINDER, prompt
from shared_reasoning.run_placement import GUIDE
from shared_reasoning.run_source import short_guide
from shared_reasoning.second_pass import read


class OrderTests(unittest.TestCase):
    def test_only_the_two_sentences_change(self):
        self.assertIn(REMINDER, short_guide())
        for case in CASES:
            full = prompt(case, "full")
            self.assertTrue(full.endswith(GUIDE))
            self.assertEqual(prompt(case, "reminder"), full + "\n\n" + REMINDER)

    def test_planner_stays_frozen_after_collection_starts(self):
        from unittest.mock import patch

        with patch("inspect.getsource", side_effect=AssertionError):
            for case in PRINT:
                self.assertIn(PLANNER, prompt(case, "full"))
        self.assertIn("def pending(", PLANNER)
        self.assertIn("return jobs", PLANNER)

    def test_excluded_block_has_the_recorded_prompt_mismatch(self):
        rows = read("order-excluded.json.gz")
        self.assertEqual(len(rows), 40)
        mismatches = 0
        for row in rows:
            self.assertIn(row["case"], PRINT)
            expected = prompt(row["case"], row["arm"])
            if row["prompt"] != sha(expected):
                mismatches += 1
                self.assertEqual(
                    row["prompt"], sha(expected.replace(PLANNER, "    jobs = []\n"))
                )
        self.assertEqual(mismatches, 17)

    def test_controls_and_calibration(self):
        for case, (_, _, _, starter, _) in PRINT.items():
            self.assertEqual(simulate(case, starter), "pass")
        self.assertEqual(simulate("proof", "S=10p"), "fail")
        self.assertEqual(simulate("proof", "S=100 S=10p F=1pp"), "pass")
        self.assertEqual(simulate("priority", "S=10p S=1pp"), "invalid")
        self.assertEqual(simulate("priority", "S A F"), "invalid")
        self.assertEqual(simulate("priority", "S=10p; F=1pp"), "invalid")
        self.assertEqual(simulate("priority", "R R R R R R F=1pp"), "invalid")

    def test_every_printer_fault_has_a_distinguishing_witness(self):
        witnesses = {
            "proof": ["S=100 A F=1hp"],
            "priority": ["S=10p A F=1hp"],
            "recall": ["S=1pp B F=10h"],
            "restart": ["S=1p0 R A F=1hp"],
            "one": ["F=1pp"],
        }
        for case, tests in witnesses.items():
            for test in tests:
                self.assertEqual(simulate(case, test), "pass")
            for fault in PRINT[case][-1]:
                with self.subTest(case=case, fault=fault):
                    self.assertTrue(
                        any(simulate(case, t, fault) == "fail" for t in tests)
                    )

    def test_invalid_variants_and_wrong_expectations_get_no_credit(self):
        self.assertEqual(
            hits({"clean": "pass", "variants": {"a": "invalid", "b": "fail"}}), {"b"}
        )
        self.assertFalse(hits({"clean": "fail", "variants": {"b": "fail"}}))
        self.assertTrue(pause("withdraw", "disable; stop; removed A"))
        self.assertFalse(pause("withdraw", "upgrade; expect A current"))
        self.assertTrue(pause("recall", "S=1pp A F=1h0"))

    def test_archive_and_unchanged_controls(self):
        data = read("order.json.gz")
        with redirect_stdout(io.StringIO()):
            records = report(data)
        self.assertEqual(len(records), 4)
        for stats, _ in records.values():
            self.assertEqual(stats["sessions"], 20)
            self.assertEqual(stats["abstained"] + stats["expanded"], 4)
        data["trials"][0]["prompt"] = "changed"
        with self.assertRaises(AssertionError):
            validate(data)

    def test_new_prompt_adds_only_the_missed_pause_sentence(self):
        for case in CASES:
            self.assertEqual(prompt(case, "full", PAUSE), prompt(case, "full"))
            text = prompt(case, "reminder", PAUSE)
            self.assertEqual(text, prompt(case, "full") + "\n\n" + PAUSE)
            self.assertNotIn(REMINDER, text)

    def test_only_first_pause_changes_even_if_later_one_has_assertion(self):
        self.assertEqual(
            uninterrupted("proof", "S S=10p F=1pp"), ("F S=10p F=1pp", False)
        )
        self.assertEqual(
            uninterrupted("proof", "S=100 B F=1ph"), ("F=100 B F=1ph", True)
        )
        self.assertEqual(
            uninterrupted("withdraw", "disable; stop; removed A; stop; upgrade"),
            ("disable; upgrade; removed A; stop; upgrade", True),
        )

    def test_non_failing_replay_does_not_earn_credit(self):
        data = read("order.json.gz")
        outcomes = {
            case: {test: "invalid" for test in table}
            for case, table in data["observations"].items()
        }
        with redirect_stdout(io.StringIO()):
            stats = pause_report(data, outcomes)
        self.assertEqual(stats["Safeword", "full"]["fail"], 0)
        self.assertEqual(stats["Safeword", "full"]["invalid"], 11)
        self.assertEqual(stats["Safeword", "full"]["requests"], 12)

    def test_new_archive_is_complete_and_counts_every_request(self):
        data = read("pause.json.gz")
        with self.assertRaises(AssertionError):
            validate(data)
        with redirect_stdout(io.StringIO()):
            report(data, PAUSE)
            counts = pause_report(data, data["replay"], PAUSE)
        for (domain, _), stats in counts.items():
            self.assertEqual(stats["requests"], 12 if domain == "Safeword" else 16)
            self.assertEqual(
                stats["passing_pauses"]
                + stats["abstained"]
                + stats["no_passing_pause"],
                stats["requests"],
            )
            self.assertEqual(
                stats["pass"] + stats["fail"] + stats["invalid"],
                stats["passing_pauses"],
            )

    def test_earlier_failure_is_separate_from_invalid_replay(self):
        for test, expected in (
            ("S=1pp S=1p0 A R F=1hp", True),
            ("S S=1p0 A R F=1hp", False),
        ):
            self.assertEqual(simulate("recall", test), "pass")
            self.assertEqual(
                simulate("recall", uninterrupted("recall", test)[0]), "invalid"
            )
            self.assertEqual(failed_before_invalid_step("recall", test), expected)
