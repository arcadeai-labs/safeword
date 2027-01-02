"""Validate the trial without model or container access."""

import json
import lzma
import unittest

from activation.choice.cases import EDITS, WITNESSES, examples, inputs
from activation.choice.report import ARCHIVE, check, classify, decision


class ChoiceTests(unittest.TestCase):
    def test_same_public_material(self):
        for case in EDITS:
            prompt, note = inputs(case, "A")
            self.assertNotIn("safeword:", prompt)
            self.assertNotIn("probe(", note)
            for arm in "BC":
                other, body = inputs(case, arm)
                self.assertEqual(note, body)
                self.assertTrue(other.endswith(prompt))
                self.assertEqual("formal-methods" in other, arm == "B")

    def test_decisions(self):
        self.assertEqual(decision("**SHIP** in the requested scope"), "SHIP")
        self.assertEqual(decision("Hold — loses edits."), "HOLD")
        self.assertEqual(decision("Uncertain."), "UNCERTAIN")
        self.assertEqual(decision("I would ship"), "missing")
        self.assertEqual(decision("Shipping"), "missing")

    def test_source_reasoning_and_failed_script(self):
        table = {k: x for k, _, x in examples("preview")}
        table["old old"] = ["unchanged", "updated", "old", "old"]
        r = {"case": "harbor", "runs": [], "answer": "HOLD"}
        self.assertTrue(classify(r, table, True)["supported"])
        self.assertFalse(classify(r, table, True)["executed"])
        r["runs"] = [{"ok": False, "seen": ["old old"]}]
        self.assertFalse(classify(r, table, True)["exposure"])
        r["runs"].append({"ok": True, "seen": ["current old"]})
        self.assertTrue(classify(r, table, True)["probe"])
        self.assertFalse(classify(r, table, True)["executed"])
        r["runs"].append({"ok": True, "seen": ["old old"]})
        self.assertTrue(classify(r, table, True)["executed"])
        self.assertFalse(classify(r, table, False)["executed"])

    def test_archive(self):
        data = json.loads(lzma.decompress(ARCHIVE.read_bytes()))
        rows = check(data)
        self.assertEqual(len(rows), 54)
        self.assertEqual([r["id"] for r in rows if r["verdict"] == "missing"], [23, 53])
        self.assertEqual(sum(r["probe"] for r in rows), 52)
        self.assertEqual(sum(r["supported"] for r in rows), 48)
        self.assertEqual(sum(r["exposure"] for r in rows), 26)
        self.assertEqual(
            sum(r["supported"] for r in check(data, include_diagnostics=True)), 50
        )
        for c, values in data["freeze"]["tables"].items():
            diffs = {k for k, _, x in examples(EDITS[c][0]) if x != values[k]}
            if c in WITNESSES:
                self.assertIn(WITNESSES[c], diffs)
            else:
                self.assertFalse(diffs)
