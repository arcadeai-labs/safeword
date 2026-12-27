"""Check the fresh grader against independently enumerated permitted inputs."""

import unittest
from itertools import permutations, product

from scope_transfer.grade import grade
from scope_transfer.validity import fixture


class LaundryTests(unittest.TestCase):
    def test_calibration(self):
        for case, controls in fixture.WITNESSES.items():
            result = grade(case, list(controls.values()), contract=fixture)
            self.assertEqual(set(result["clean"]), {"pass"})
            for i, fault in enumerate(controls):
                self.assertEqual(result["faults"][fault]["caught"], [i], fault)

    def test_start_combinations(self):
        for hatch, coins, free, program, kg in product(
            ["locked", "unlocked"],
            range(10),
            ["yes", "no"],
            ["normal", "wool"],
            range(1, 10),
        ):
            blocked = (
                hatch == "unlocked"
                or (coins < 4 and free == "no")
                or kg > 8
                or (program == "wool" and kg > 5)
            )
            expected = "BLOCK" if blocked else "START"
            test = f"{hatch} {coins} {free} {program} {kg}={expected}"
            self.assertEqual(fixture.evaluate("a", test), "pass", test)

    def test_all_sensor_orderings(self):
        priority = "LHDUWS"
        self.assertEqual(fixture.evaluate("b", "-=OK"), "pass")
        for n in range(1, 7):
            for sensors in permutations(priority, n):
                highest = min(sensors, key=priority.index)
                test = "".join(sensors) + "=" + highest
                self.assertEqual(fixture.evaluate("b", test), "pass", test)

    def test_dryer_histories(self):
        # Derive time from the count of running ticks and the presence of a bonus.
        def extend(history, state, ticks):
            for op in "OCRBT":
                next_state = {
                    "O": "open",
                    "C": "paused" if state == "open" else state,
                    "R": "running" if state == "paused" else state,
                }.get(op, state)
                used = ticks + int(op == "T" and state == "running")
                actions = [*history, op]
                left = 3 + 2 * int("B" in actions) - used
                light = "F" if left == 0 else "A" if next_state == "running" else "P"
                test = " ".join(actions) + f"={light}{left}"
                self.assertEqual(fixture.evaluate("c", test), "pass", test)
                if left and len(actions) < 7:
                    extend(actions, next_state, used)

        extend([], "running", 0)

    def test_invalid_observations(self):
        for test in ("O R C", "O=A3 T T T T T T T", "T T T=F0 B", "A3 T", "O  C=P3"):
            self.assertEqual(fixture.evaluate("c", test), "invalid", test)
        self.assertEqual(fixture.evaluate("c", "O=A3 C=P3"), "fail")
