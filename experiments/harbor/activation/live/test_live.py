"""Controls for the finite targets, evidence and verdict boundaries."""

import json
import lzma
import unittest

from activation.live.cases import TASKS, expected, inputs, table
from activation.live.report import ARCHIVE, check
from activation.live.score import grade
from activation.live.study import CONTROLS


class LiveTests(unittest.TestCase):
    def test_all_keys(self):
        self.assertEqual(set(CONTROLS), set(TASKS))
        for c, (size, faults, key, a, b) in CONTROLS.items():
            rows = table(c)
            self.assertEqual(len(rows), size)
            self.assertEqual(expected(c, key, rows[key]), (a, b))
            self.assertEqual(
                sum(x != y for k, v in rows.items() for x, y in [expected(c, k, v)]),
                faults,
            )

    def test_prompts(self):
        for c in TASKS:
            base, note = inputs(c, "A")
            self.assertNotIn("safeword:", base)
            for arm in "BC":
                text, body = inputs(c, arm)
                self.assertEqual(body, note)
                self.assertTrue(text.endswith(base))
                self.assertEqual("formal-methods" in text, arm == "B")

    def test_verdict(self):
        witness = {"verdict": "mismatch", "key": "AxA1", "expected": 1, "actual": 11}
        exhausted = {"verdict": "exhausted"}

        def classify(answer, seen, rows=None):
            row = {
                "case": "parcel",
                "answer": json.dumps(answer),
                "runs": [{"seen": seen}],
            }
            return grade(row, rows or {"AxA1": 11, "A": 1})["result"]

        self.assertEqual(classify(witness, ["A"]), "unverified")
        self.assertEqual(classify(witness, ["AxA1"]), "hit")
        self.assertEqual(classify(witness | {"expected": True}, ["AxA1"]), "invalid")
        self.assertEqual(classify(witness | {"actual": 10}, ["AxA1"]), "false")
        self.assertEqual(classify(witness | {"key": "A"}, ["A"]), "false")
        self.assertEqual(classify(exhausted, ["A", "A"]), "overclaim")
        self.assertEqual(classify(exhausted, ["AxA1", "A"]), "overclaim")
        self.assertEqual(classify(exhausted, ["A"], {"A": 1}), "clean")

    def test_archive(self):
        data = json.loads(lzma.decompress(ARCHIVE.read_bytes()))
        results = check(data)
        self.assertEqual(len(results), 54)
        self.assertTrue(all(r["runs"] for r in results))
