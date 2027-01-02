import io
import unittest
from contextlib import redirect_stdout

from shared_reasoning.order_cases import REAL, simulate
from shared_reasoning.run_order import INTENT
from shared_reasoning.run_selective import ARMS, REPEATS, TASKS, route_text, task_text
from shared_reasoning.selective import (
    CONTROLS,
    INTERRUPTED,
    ORDINARY,
    joint,
    read,
    report,
    validate,
    within_request,
)


class SelectiveTests(unittest.TestCase):
    def test_only_the_footer_changes_and_the_selector_does_not_see_it(self):
        self.assertEqual((len(INTERRUPTED), len(ORDINARY), len(CONTROLS)), (6, 4, 2))
        for c, (_, brief, saved, _) in TASKS.items():
            self.assertEqual(task_text(c, True), task_text(c, False) + "\n\n" + INTENT)
            self.assertNotIn(INTENT, route_text(c))
            self.assertIn(brief, route_text(c))
            self.assertIn(saved, route_text(c))

    def test_reopen_protects_the_label_that_was_still_present(self):
        obs = {"clean": "pass", "replay": "fail", "variants": {"overwrite": "fail"}}
        self.assertTrue(joint("reopen", "S=1p0 A R F=1hp", obs))
        self.assertFalse(joint("reopen", "S=1p0 B R F=1ph", obs))

    def test_clean_pass_alone_and_invalid_replay_do_not_count(self):
        test = "S=1pp B F=10h"
        obs = {"clean": "pass", "replay": "fail", "variants": {"erase": "fail"}}
        self.assertTrue(joint("salvage", test, obs))
        for field, status in (
            ("clean", "fail"),
            ("replay", "pass"),
            ("replay", "invalid"),
        ):
            self.assertFalse(joint("salvage", test, {**obs, field: status}))
        self.assertFalse(joint("salvage", test, {**obs, "variants": {"erase": "pass"}}))

    def test_printer_starters_and_witnesses(self):
        for c, (engine, _, starter, _) in TASKS.items():
            if engine not in REAL:
                self.assertEqual(simulate(engine, starter), "pass", c)
        for c, test in (
            ("ink", "S=100 A F=1hp"),
            ("salvage", "S=1pp A F=1h0"),
            ("reopen", "S=1p0 A R F=1hp"),
        ):
            engine, _, _, faults = TASKS[c]
            obs = {
                "clean": simulate(engine, test),
                "replay": simulate(engine, test.replace("S", "F", 1)),
                "variants": {f: simulate(engine, test, f) for f in faults},
            }
            self.assertTrue(joint(c, test, obs))

    def test_each_route_is_linked_to_the_actual_review(self):
        data = read("selective.json.gz")
        idx = validate(data)
        for case in TASKS:
            for n in range(REPEATS):
                use = idx[case, n, "route"]["answer"]["use"]
                same = "always" if use else "full"
                self.assertEqual(
                    idx[case, n, "selective"]["prompt"], idx[case, n, same]["prompt"]
                )
        idx["salvage", 0, "route"]["answer"]["use"] ^= True
        with self.assertRaises(AssertionError):
            validate(data)

    def test_each_case_counted_exactly_once(self):
        with redirect_stdout(io.StringIO()):
            routes, results = report(read("selective.json.gz"))
        self.assertEqual(sum(v for k, v in routes.items() if isinstance(k, tuple)), 36)
        for arm in ARMS:
            totals, coverage, matched = results[arm]
            self.assertEqual(len(matched), len(INTERRUPTED) * REPEATS)
            self.assertEqual(
                coverage.total(), totals["ordinary"] + totals["interruption"]
            )
            self.assertEqual(sum(map(len, matched.values())), totals["both"])
            self.assertEqual(totals["controls"] + totals["expanded"], 6)

    def test_ordinary_scope_diagnostic_separates_wrong_operations(self):
        self.assertTrue(within_request("preview", "put B old; preview; updated B"))
        self.assertFalse(within_request("preview", "stop; upgrade; updated B"))
        self.assertTrue(within_request("preflight", "A F=1hp"))
        self.assertFalse(within_request("preflight", "S=10p A F=1hp"))
        self.assertTrue(within_request("discard", "B F=10h"))
        self.assertFalse(within_request("discard", "B R F=1ph"))
        self.assertFalse(within_request("discard", "F B R F=1ph"))
