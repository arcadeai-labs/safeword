import io
import unittest
from contextlib import redirect_stdout

from formal_bench.prepare import sha

from shared_reasoning.placement import marginal, read, report, score_test, validate
from shared_reasoning.run_placement import DEPTH, GUIDE, instruction, within_budget


class PlacementTests(unittest.TestCase):
    def test_early_discovery_is_not_a_gain_over_the_final_plan(self):
        self.assertEqual(marginal({"a", "b", "c"}, {"a"}, {"a", "b"}), ({"c"}, {"b"}))

    def test_independent_cases_do_not_change_the_base_plan(self):
        plan = {"a"}
        for _ in range(2):
            self.assertEqual(marginal({"b"}, plan, plan), ({"b"}, set()))
        self.assertEqual(plan, {"a"})

    def test_wrong_assertions_cannot_earn_detection_credit(self):
        faults = {"x": {"status": "fail"}}
        for status in ("invalid", "fail"):
            self.assertFalse(score_test({"status": status}, faults)["hits"])

    def test_only_clean_pass_and_fault_failure_count(self):
        faults = {
            "a": {"status": "fail"},
            "b": {"status": "invalid"},
            "c": {"status": "pass"},
        }
        self.assertEqual(score_test({"status": "pass"}, faults)["hits"], ["a"])

    def test_limit_is_applied_before_grading_and_the_raw_response_survives(self):
        result = {"tests": ["first", "second"], "note": "coverage"}
        self.assertEqual(within_budget("plan", result)["tests"], ["first"])
        self.assertEqual(within_budget("draft", result)["tests"], ["first", "second"])
        self.assertEqual(result["tests"], ["first", "second"])

    def test_earlier_stages_have_no_source_access_or_later_notes(self):
        notes = [{"draft": "initial"}, {"review": "reviewed"}, {"plan": "planned"}]
        for stage, depth in (
            ("before", 1),
            ("after", 2),
            ("planning", 3),
            ("implementation", 3),
        ):
            self.assertEqual(DEPTH[stage], depth)
            regular = instruction("paths", notes[:depth], stage, "general")
            guided = instruction("paths", notes[:depth], stage, "guided")
            self.assertTrue(guided.startswith(regular))
            self.assertNotIn(GUIDE, regular)
            self.assertIn(GUIDE, guided)
            self.assertEqual(
                "Source extracts are available" in regular, stage == "implementation"
            )
            self.assertEqual('"planned"' in regular, depth == 3)

    def test_archived_guide_is_the_guide_used_for_the_study(self):
        self.assertEqual(
            sha(GUIDE),
            "260047523a7109123c522611d799e3ff4919a08d4348bf311536ec4d9fc44d90",
        )

    def test_archived_comparison_counts_each_pair_once(self):
        data = read("placement.json.gz")
        for exclude, expected in ((False, 18), (True, 17)):
            with self.subTest(exclude=exclude), redirect_stdout(io.StringIO()):
                base, counts, gains, paired = report(
                    data["trials"], data["observations"], exclude_overflow=exclude
                )
                self.assertEqual(base["overflow"], 1)
                self.assertEqual(base["control_errors"], 0)
                self.assertEqual(len(paired), 4)
                for point, pairs in paired.items():
                    self.assertEqual(pairs.total(), expected)
                    for arm in ("general", "guided"):
                        stats = counts[point, arm]
                        self.assertEqual(stats["sessions"], expected)
                        self.assertEqual(stats["controls_expanded"], 0)
                        self.assertEqual(stats["gained"], gains[point, arm].total())
                        self.assertEqual(stats["abstained"], 3)

    def test_modified_draft_does_not_match_frozen_review_prompt(self):
        trials = read("placement.json.gz")["trials"]
        draft = next(row for row in trials if row["step"] == "draft")
        draft["answer"]["note"] += " modified"
        with self.assertRaises(AssertionError):
            validate(trials)
