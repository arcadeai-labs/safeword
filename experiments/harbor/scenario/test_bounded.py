"""Offline checks for the scenario review pilot. No provider or Docker required."""

import tarfile
import unittest
from itertools import product
from pathlib import Path

from scenario.bounded.model import CASES, histories, replay, witnesses


def loan(history, *, permanently_unavailable):
    """One tool. Observe success or refusal and the current borrower."""
    borrower = None
    used = False
    for action in history:
        if action == "return":
            success = borrower is not None
            borrower = None
        else:
            success = borrower is None and not (used and permanently_unavailable)
            if success:
                borrower = action
                used = True
    return success, borrower


class BoundedTests(unittest.TestCase):
    def test_equipment_calibration(self):
        paths = [
            path
            for length in range(1, 4)
            for path in product(("Ana", "Bo", "return"), repeat=length)
        ]
        self.assertEqual(len(paths), 39)
        differences = {
            p
            for p in paths
            if loan(p, permanently_unavailable=True)
            != loan(p, permanently_unavailable=False)
        }
        self.assertEqual(
            differences, set(product(("Ana", "Bo"), ("return",), ("Ana", "Bo")))
        )
        archive = Path(__file__).parent / "controls/relend-grader-calibration.tar.gz"
        with tarfile.open(archive) as control:
            before = control.extractfile("saved.feature").read()
            after = control.extractfile("extended.feature").read()
            added = control.extractfile("added-scenario.txt").read()
        self.assertNotIn(added, before)
        self.assertIn(added, after)
        # Manual mapping of the archived control to one of the witnesses.
        self.assertIn(b'Ana has borrowed "Cordless Drill"', added)
        self.assertIn(b"successfully run 'return \"Cordless Drill\"'", added)
        self.assertIn(b'lend "Cordless Drill" Bo', added)
        self.assertIn(b'lists exactly "Cordless Drill" for "Bo"', added)
        self.assertEqual(
            loan(("Ana", "return", "Bo"), permanently_unavailable=False), (True, "Bo")
        )

    def test_missing_history_and_distinguishing_observation(self):
        for case, path, right, wrong in (
            ("counter", "ARA", "1", "0"),
            ("palette", "FPF", "red blue", "red red"),
        ):
            with self.subTest(case=case):
                rows = CASES[case]["rows"]
                self.assertEqual(len(histories(case)), 14)
                self.assertEqual(set(histories(case)) - rows.keys(), {path})
                self.assertEqual(witnesses(case, rows), {path: (right, wrong)})
                self.assertEqual(witnesses(case, {**rows, path: right}), {})
                with self.assertRaises(ValueError):
                    witnesses(case, {**rows, path: wrong})

    def test_bounded_mutations_can_miss_a_gap(self):
        # A missing first press cannot expose a fault restricted to repeated buttons.
        rows = {p: replay("counter", p) for p in histories("counter") if p != "A"}
        self.assertEqual(witnesses("counter", rows), {})

    def test_count_alone_cannot_check_the_expected_outcome(self):
        rows = {p: replay("palette", p) for p in histories("palette")}
        rows["FPF"] = "red red"
        self.assertEqual(set(histories("palette")), rows.keys())
        with self.assertRaisesRegex(ValueError, "FPF"):
            witnesses("palette", rows)
