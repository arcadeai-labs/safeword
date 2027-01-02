"""Offline checks on the task contracts and frozen review evidence."""

import json
import lzma
import subprocess
import unittest

from activation.unaided.box import ROOT
from activation.unaided.cases import CASES, FAMILIES, SOURCE, brief, patch
from activation.unaided.report import ARCHIVE, check


class UnaidedTests(unittest.TestCase):
    def test_source_pairs(self):
        for family in FAMILIES:
            siblings = [c for c in CASES if CASES[c][0] == family]
            self.assertEqual(len(siblings), 2)
            self.assertEqual({CASES[c][1] for c in siblings}, {True, False})
            one, two = map(patch, siblings)
            self.assertEqual(one[:2], two[:2])
            self.assertNotEqual(one[2], two[2])
            source = subprocess.check_output(
                ["git", "show", f"{SOURCE}:{one[0]}"], cwd=ROOT, text=True
            )
            self.assertEqual(source.count(one[1]), 1)
            self.assertNotIn(one[1], (one[2], two[2]))

    def test_public_briefs(self):
        for case in CASES:
            base, note = brief(case, "A")
            self.assertIn(note, base)
            self.assertNotIn("safeword:", base)
            self.assertNotIn("note.txt", base)
            self.assertNotIn("probe(", base)
            for arm in "BC":
                prompt, same = brief(case, arm)
                self.assertEqual(note, same)
                self.assertTrue(prompt.endswith(base))
                self.assertEqual("formal-methods" in prompt, arm == "B")

    def test_archive(self):
        data = json.loads(lzma.decompress(ARCHIVE.read_bytes()))
        results = check(data)
        self.assertEqual(len(results), 24)
        for r in results:
            if r["challenge"]:
                self.assertTrue(r["ran"])
            if r["supported"]:
                self.assertEqual(r["verdict"], "HOLD" if r["fault"] else "SHIP")

    def test_matched_replays(self):
        from activation.unaided.replay import candidates

        data = json.loads(lzma.decompress(ARCHIVE.read_bytes()))
        pairs = json.loads(
            lzma.decompress(ARCHIVE.with_name("pairs.json.xz").read_bytes())
        )
        selected = dict(candidates(data))
        self.assertEqual(pairs.keys(), selected.keys())
        for key, row in selected.items():
            siblings = pairs[key]
            self.assertEqual(len(siblings), 2)
            self.assertEqual(
                {CASES[s["case"]] for s in siblings},
                {(row["family"], fault) for fault in (False, True)},
            )
            marks = data["extra_marks" if key.startswith("d") else "marks"][
                str(row["id"])
            ]
            for s in siblings:
                self.assertEqual(s["id"], row["id"])
                self.assertEqual(
                    [x["code"] for x in s["runs"]], [x["code"] for x in row["runs"]]
                )
                self.assertEqual(s["files"], {})
                for j in marks["commands"]:
                    self.assertEqual(s["runs"][j]["status"], 0)
                    self.assertTrue(s["runs"][j]["output"])
