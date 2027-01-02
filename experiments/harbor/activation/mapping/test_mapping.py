import gzip
import io
import json
import unittest
from contextlib import redirect_stdout
from unittest.mock import patch

from activation.mapping.checks import assess, detected, feedback, saved
from activation.mapping.fixtures import TASKS, domain, model
from activation.mapping.report import ARCHIVE, report, unpack
from activation.mapping.study import ARMS, inputs


class MappingTests(unittest.TestCase):
    def test_feedback_only_uses_the_public_contract(self):
        for case in TASKS:
            prompts, notes = zip(*(inputs(case, a) for a in ARMS), strict=True)
            if case == "limit":
                self.assertEqual(len(set(prompts)), 1)
                self.assertEqual(len(set(notes)), 1)
                continue
            self.assertEqual(notes[0], notes[1])
            self.assertEqual(notes[0], notes[2])
            self.assertEqual(prompts[2], prompts[3])
            self.assertTrue(prompts[2].endswith(prompts[0]))
            with patch("activation.mapping.checks.model", wraps=model) as oracle:
                self.assertEqual(notes[3], notes[2] + "\n\n" + feedback(case))
                self.assertEqual(
                    [c.args for c in oracle.call_args_list],
                    [(case, x) for x in domain(case)],
                )

    def test_clean_reference_independent_partitions(self):
        for case in ("bay", "freight", "queue"):
            for x in domain(case):
                a, b, c, d = x
                if case == "bay":
                    allowed = (
                        d == "NORMAL"
                        and b == "BADGE"
                        and (a == "STAFF" or c == "BRIEFED")
                    )
                    expected = (
                        ("OPEN", "GREEN")
                        if allowed
                        else ("SHUT", "RED" if d == "ALARM" else "AMBER")
                    )
                elif case == "freight":
                    amount = {"1": 3, "2": 6, "3": 9, "4": 12}[a]
                    amount += 4 if c == "REMOTE" else 0
                    if b == "PLAN":
                        amount -= 3
                    amount = min(amount, 10)
                    if d == "COUPON":
                        amount = max(0, amount - 2)
                    expected = (
                        str(amount),
                        "1" if b == "PLAN" and amount >= 6 else "0",
                    )
                else:
                    shown = "A" if (a, b) == ("SAVE", "KEEP") else "OLD"
                    if d == "CANCEL":
                        expected = (shown, "NONE")
                    elif a == "DROP" and b == "KEEP":
                        expected = ("B", "OK")
                    else:
                        expected = (shown, "STALE")
                self.assertEqual(model(case, x), expected, (case, x))

    def test_partial_observation_and_bad_clean_expectation(self):
        values = {
            "clean": [True, "A", "STALE"],
            "wrong": [True, "A", "OK"],
            "invalid": None,
        }
        self.assertFalse(detected(("A", "-"), values))
        self.assertEqual(detected(("A", "STALE"), values), {"wrong"})
        table = {("SAVE", "KEEP", "LIVE", "SEND"): values}
        answer = json.dumps(
            {"test": "SAVE KEEP LIVE SEND => A OK", "why": "x", "both": [1, 2, 3, 4]}
        )
        self.assertEqual(assess("queue", answer, table), ("fail", set(), (1, 0)))
        self.assertEqual(
            assess("queue", answer.replace("A OK", "A -"), table)[0], "redundant"
        )
        self.assertEqual(assess("limit", answer, table)[0], "expanded")
        self.assertEqual(assess("queue", "{}", table)[0], "malformed")

    def test_originals_and_complete_archive(self):
        data = json.loads(gzip.decompress(ARCHIVE.read_bytes()))
        tables = unpack(data)
        for case, table in tables.items():
            self.assertEqual(len(saved(case)), len(TASKS[case][2]))
            for x, y in saved(case).items():
                self.assertNotIn("clean", detected(y, table[x]))
        with redirect_stdout(io.StringIO()):
            results = report(data)
            self.assertEqual(set(results), set(ARMS))
            self.assertEqual([results[a][0]["gain"] for a in ARMS], [22, 19, 21, 23])
            self.assertEqual([results[a][0]["engine"] for a in ARMS], [7, 7, 9, 8])
            self.assertEqual([len(results[a][2]) for a in ARMS], [11, 9, 9, 10])
            self.assertEqual(
                [sum(v >= 2 for v in results[a][2].values()) for a in ARMS],
                [7, 6, 7, 8],
            )
            for counts, _, _ in results.values():
                self.assertEqual(counts["control abstain"], 3)
            data["rows"].pop()
            with self.assertRaises(AssertionError):
                report(data)
