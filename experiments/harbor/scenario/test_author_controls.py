"""Offline contrasts extracted from the scenario author experiments in GT6JKR."""

import json
import unittest
from pathlib import Path

from scenario.archived_passages import read_ledger_pairs
from scenario.author_controls import ReportCheck, choice_shortcuts, report_shortcuts

HERE = Path(__file__).resolve().parent
CASES = json.loads((HERE / "controls/author-examples.json").read_text())


class AuthorControlsTests(unittest.TestCase):
    def test_same_number_of_successes_can_leave_different_shortcuts(self) -> None:
        cases = CASES["bins"]
        self.assertEqual(
            choice_shortcuts(cases["one_target"]["rows"]),
            {"fixed_target", "target_from_value"},
        )
        correlated = cases["correlated"]["rows"]
        independent = cases["independent"]["rows"]
        self.assertEqual(len(correlated), len(independent))
        self.assertEqual(
            choice_shortcuts(correlated * 2), {"target_from_value", "value_from_target"}
        )
        self.assertEqual(choice_shortcuts(independent), set())
        self.assertEqual(
            choice_shortcuts(independent[1:]), {"fixed_value", "value_from_target"}
        )
        self.assertEqual(
            choice_shortcuts(independent[:2]),
            choice_shortcuts(cases["one_target"]["rows"]),
        )

    def test_dates_expose_wrong_sort_without_an_extra_example(self) -> None:
        for stage, survives in (("first", True), ("repair", False)):
            case = CASES["sorting"][stage]
            with self.subTest(stage=stage):
                self.assertEqual(
                    "descending_id" in report_shortcuts(case["items"], case["checks"]),
                    survives,
                )

    def test_named_check_through_the_real_controls_is_sufficient(self) -> None:
        case = CASES["team"]
        items, visible = case["items"], case["checks"]
        named: ReportCheck = case["named_check"]
        gaps = {"fixed_team", "first_team"}
        self.assertEqual(report_shortcuts(items, visible), gaps)
        self.assertEqual(report_shortcuts(items, [*visible, named]), set())
        direct: ReportCheck = {**named, "path": "filter"}
        for order in ([direct, *visible], [*visible, direct]):
            self.assertEqual(report_shortcuts(items, order), gaps)

    def test_incorrect_or_absent_evidence_cannot_defeat_every_shortcut(self) -> None:
        with self.assertRaises(ValueError):
            choice_shortcuts([])
        case = CASES["team"]
        with self.assertRaises(ValueError):
            report_shortcuts(case["items"], [])
        with self.assertRaises(ValueError):
            report_shortcuts(
                case["items"], [{"path": "desk", "team": "Cedar", "expected": ["B"]}]
            )
        named: ReportCheck = case["named_check"]
        with self.assertRaises(ValueError):
            report_shortcuts(case["items"], [{**named, "path": "unknown"}])

    def test_outline_needs_one_literal_ledger_entry(self) -> None:
        case = CASES["preview"]
        original = case["ledger"]
        fixed = original.replace("### Scenario Outline:", "### Scenario:")
        fixture = {
            "feature": case["feature"],
            "path": "features/change.feature",
            "ledgers": {"approved": original, "corrected": fixed},
        }
        rows = read_ledger_pairs([fixture])
        for lane, matches in (("approved", 0), ("corrected", 1)):
            row = rows[lane]
            self.assertTrue(row["exactPath"])
            self.assertEqual((row["examples"], row["expected"]), (2, 1))
            self.assertEqual((row["recognized"], row["exact"]), (matches, matches))
