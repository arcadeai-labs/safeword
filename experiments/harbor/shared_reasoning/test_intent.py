import io
import unittest
from contextlib import redirect_stdout

from shared_reasoning.intent import REQUIRED, joint_report, preserves
from shared_reasoning.order import PAUSES, validate
from shared_reasoning.order_cases import CASES
from shared_reasoning.run_order import INTENT, PAUSE, REMINDER, prompt
from shared_reasoning.second_pass import read


class IntentTests(unittest.TestCase):
    def test_adds_only_the_new_sentence(self):
        self.assertEqual(set(REQUIRED), PAUSES)
        for case in CASES:
            guide = prompt(case, "full", INTENT)
            self.assertEqual(guide, prompt(case, "full", PAUSE))
            candidate = prompt(case, "reminder", INTENT)
            self.assertEqual(candidate, guide + "\n\n" + INTENT)
            self.assertNotIn(PAUSE, candidate)
            self.assertNotIn(REMINDER, candidate)

    def test_recall_needs_an_edit_before_finishing_with_removal_active(self):
        witness = "S=1pp B F=10h"
        self.assertTrue(preserves("recall", witness, {"erase"}))
        self.assertFalse(preserves("recall", witness, {"lateProof"}))
        for test in ("S=1pp B R F=1ph", "S=1pp F=100 A R F=1hp", "B F=10h"):
            self.assertFalse(preserves("recall", test, {"erase"}))

    def test_reversal_needs_restoration_and_edit_protection(self):
        steps = "upgrade; disable; stop; put B edited; enable; upgrade; expect A current; expect B edited"
        self.assertTrue(preserves("reverse", steps, {"edit", "reenable"}))
        self.assertFalse(preserves("reverse", steps, {"edit"}))
        self.assertFalse(preserves("reverse", steps, {"reenable"}))
        self.assertFalse(
            preserves(
                "reverse", steps.replace("put B edited; ", ""), {"edit", "reenable"}
            )
        )

    def test_patch_requires_completion(self):
        steps = "put A old; stop; put A changed; upgrade; expect A changed"
        self.assertFalse(preserves("patch", steps, {"intervening"}))
        self.assertTrue(
            preserves("patch", steps + "; expect B current", {"intervening"})
        )

    def test_missed_pause_and_original_behavior_must_coincide(self):
        data = read("pause.json.gz")
        with redirect_stdout(io.StringIO()):
            results = joint_report(
                validate(data, PAUSE), data["observations"], data["replay"]
            )
        printer = results["Printer", "reminder"]
        self.assertEqual(printer["missed_pause"], 14)
        self.assertEqual(printer["both"], 12)
        self.assertEqual(printer["recall"], 0)

    def test_all_interruption_requests_count(self):
        data = read("intent.json.gz")
        prior = validate(read("pause.json.gz"), PAUSE)
        index = validate(data, INTENT)
        for key, row in index.items():
            self.assertEqual(
                row["prompt"] == prior[key]["prompt"], row["arm"] == "full"
            )
        with redirect_stdout(io.StringIO()):
            results = joint_report(index, data["observations"], data["replay"])
        for (domain, _), stats in results.items():
            self.assertEqual(stats["requests"], 12 if domain == "Safeword" else 16)
            self.assertLessEqual(
                stats["both"], min(stats["behavior"], stats["missed_pause"])
            )
