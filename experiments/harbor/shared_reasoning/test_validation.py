import unittest
from copy import deepcopy

from shared_reasoning.run_validation import request
from shared_reasoning.second_pass import frozen, read
from shared_reasoning.validation import assess, preflight, replay_decision


class ValidationTests(unittest.TestCase):
    def test_count_nonempty_steps_at_the_exact_limit(self):
        test = "enable; " * 10 + "upgrade; ; expect A current;"
        self.assertEqual(preflight(test), "accept")
        self.assertEqual(preflight("enable; " + test), "invalid")

    def test_conflicting_assertions_for_one_operation(self):
        self.assertEqual(preflight("reset; unchanged B; removed B"), "conflict")
        self.assertEqual(
            preflight("upgrade; expect B current; expect B absent"), "conflict"
        )

    def test_new_operation_resets_both_observations(self):
        self.assertEqual(
            preflight(
                "upgrade; created B; expect B current; full; removed B; expect B absent"
            ),
            "accept",
        )

    def test_manual_write_changes_contents_but_not_last_report(self):
        self.assertEqual(
            preflight("upgrade; expect A current; put A custom; expect A custom"),
            "accept",
        )
        self.assertEqual(
            preflight("upgrade; created A; put A custom; unchanged A"), "conflict"
        )

    def test_preview_reports_intent_not_the_resulting_bytes(self):
        self.assertEqual(preflight("preview; created A; expect A absent"), "accept")

    def test_no_assertion_or_no_operation(self):
        for test in ("", "enable; upgrade", "expect B absent; upgrade; created B"):
            self.assertEqual(preflight(test), "invalid")

    def test_disagreement_and_missing_observation_are_not_invalid_tests(self):
        self.assertEqual(replay_decision({"status": "fail"}), "review")
        self.assertEqual(replay_decision("invalid"), "invalid")
        self.assertEqual(replay_decision("pass"), "accept")
        for observation in (None, {}, "timeout"):
            self.assertEqual(replay_decision(observation), "inconclusive")

    def test_review_inputs_exclude_existing_cases_and_grader_labels(self):
        suites, _ = frozen()
        original = ("real", "toggle", 0)
        item = ("real", "toggle", "upgrade; expect A current")
        before = request(item, suites)
        suites[original]["evidence"] = {"hidden": "mutant"}
        suites[original]["answer"] = {"tests": ["secret"]}
        self.assertEqual(request(item, suites), before)

    def test_replay_retains_hits_and_does_not_silence_failures(self):
        rows = read("second_pass.json.gz")
        snapshot = deepcopy(rows)
        suites, _ = frozen()
        counts = assess(rows, read("validation.json.gz"), suites)
        self.assertEqual(rows, snapshot)
        for arm, gains in (("guided", 13), ("general", 10)):
            replay = counts[arm, "preflight+run"]
            self.assertEqual(replay["accept"], 32)
            self.assertEqual(replay["gains"], gains)
            self.assertEqual(replay["faults_routed_to_review"], gains)
            blind = counts[arm, "preflight+blind"]
            self.assertEqual(blind["gains"], gains)
            self.assertEqual(blind["missed_problem"], 0)
        self.assertEqual(counts["guided", "preflight+run"]["review"], 2)
        self.assertEqual(counts["guided", "preflight+blind"]["invalid"], 1)
        self.assertEqual(counts["guided", "preflight+blind"]["conflict"], 1)
        self.assertEqual(counts["guided", "preflight+blind"]["held_clean"], 1)
