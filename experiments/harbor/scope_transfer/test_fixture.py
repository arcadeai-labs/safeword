"""Check the evaluator separately from the author trials."""

import random
import unittest
from itertools import product

from scope_transfer.fixture import WITNESSES, evaluate
from scope_transfer.grade import grade


class FixtureTests(unittest.TestCase):
    def test_isolated_witnesses(self):
        for case, controls in WITNESSES.items():
            result = grade(case, list(controls.values()))
            self.assertEqual(set(result["clean"]), {"pass"})
            for i, fault in enumerate(controls):
                self.assertEqual(result["faults"][fault]["caught"], [i], fault)

    def test_bad_checks_get_no_credit(self):
        for tests, status in [
            (["42 EXPECT HOOK8"], "fail"),
            (["42"], "invalid"),
            (["42 EXPECT HOOK7"] * 2, "invalid"),
        ]:
            result = grade("d", tests)
            self.assertEqual(set(result["clean"]), {status})
            self.assertFalse(result["faults"]["adjacent_hook"]["caught"])

    def test_all_departures(self):
        for home, signed, dry, shell, permit, red in product((True, False), repeat=6):
            hold = (
                red
                or not signed
                or (not home and not permit)
                or (not dry and not shell)
            )
            words = [
                "HOUSE" if home else "LOAN",
                "SIGNED" if signed else "UNSIGNED",
                "DRY" if dry else "WET",
                "SHELL" if shell else "PLAIN",
                "PERMIT" if permit else "NONE",
                "RED" if red else "CLEAR",
                "EXPECT",
                "HOLD" if hold else "GO",
            ]
            self.assertEqual(evaluate("a", " ".join(words)), "pass", words)

    def test_all_lookups(self):
        rooms = list("ABC")
        optional = rooms + ["NONE"]
        days = ["BEFORE", "OPENING", "MIDDLE", "CLOSING", "AFTER"]
        slips = ["NONE"] + [f"{age}-{r}" for age in ("TODAY", "OLD") for r in rooms]
        for home, temp, day, slip, closed in product(
            rooms, optional, days, slips, optional
        ):
            if slip.startswith("TODAY-"):
                room = slip[-1]
            elif temp == "NONE" or day in ("BEFORE", "AFTER"):
                room = home
            else:
                room = temp
            guide = "DESK" if room == closed else room
            test = f"{home} {temp} {day} {slip} {closed} EXPECT {guide} {home}"
            self.assertEqual(evaluate("b", test), "pass", test)

    def test_sampled_histories_against_publication_log(self):
        rng = random.Random(385)
        for _ in range(5000):
            drafts = {}
            published = ["WHITE"]
            steps = []
            for _ in range(10):
                actor = rng.choice("AB")
                if actor not in drafts:
                    action = "START"
                    drafts[actor] = (len(published), published[-1])
                else:
                    action = rng.choice(
                        ["CUT", "SAVE", "SET-BLUE", "SET-GOLD", "SET-WHITE"]
                    )
                    if action.startswith("SET-"):
                        drafts[actor] = (drafts[actor][0], action[4:])
                    else:
                        version, text = drafts.pop(actor)
                        if action == "SAVE" and version == len(published):
                            published.append(text)
                steps.append(actor + "-" + action)
                test = " ".join([*steps, "EXPECT", published[-1]])
                self.assertEqual(evaluate("c", test), "pass", test)
