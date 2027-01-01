"""Offline contract, assignment and replay checks for the assertion comparison."""

import json
import lzma
import subprocess
import unittest

from activation.assertions.cases import ASK, CASES, EDITS, brief, patch
from activation.assertions.replay import ARCHIVE, siblings
from activation.assertions.report import score
from activation.unaided.box import ROOT
from activation.unaided.cases import SOURCE


class AssertionsTests(unittest.TestCase):
    def test_prompt_pairing(self):
        for case in CASES:
            base, context = brief(case, "A")
            self.assertIn(context, base)
            self.assertNotIn("safeword:", base)
            self.assertNotIn("assertion", base)
            for arm in "ABCD":
                prompt, note = brief(case, arm)
                self.assertEqual(context, note)
                prefix = (
                    "Use Skill to invoke safeword:formal-methods first. "
                    if arm in "BD"
                    else ""
                )
                self.assertEqual(prompt.count(ASK), int(arm in "CD"))
                self.assertEqual(prompt.replace(ASK, ""), prefix + base)

    def test_disjoint_variants(self):
        for family in EDITS:
            safe, bad = sorted(
                (c for c in CASES if CASES[c][0] == family), key=CASES.get
            )
            for case in (safe, bad):
                self.assertEqual(siblings(case), (safe, bad, family))
            patches = [patch(case) for case in siblings(bad)]
            path, before, _ = patches[0]
            self.assertEqual({entry[:2] for entry in patches}, {(path, before)})
            self.assertEqual(len({before, *(entry[2] for entry in patches)}), 4)
            source = subprocess.check_output(
                ["git", "show", f"{SOURCE}:{path}"], text=True, cwd=ROOT
            )
            self.assertEqual(source.count(before), 1)

    def test_archive(self):
        data = json.loads(lzma.decompress(ARCHIVE.read_bytes()))
        scores = score(data)
        self.assertEqual(len(scores), 24)
        self.assertEqual(
            len({(r["arm"], r["family"], r["faulty"]) for r in scores}), 24
        )
        for r in scores:
            if r["main"] or r["other"]:
                self.assertTrue(r["kept"])
            if r["supported"]:
                self.assertEqual(r["verdict"], "HOLD" if r["faulty"] else "SHIP")

    def test_refuses_credit_for_failing_safe_control(self):
        data = json.loads(lzma.decompress(ARCHIVE.read_bytes()))
        hit = next(r for r in score(data) if r["main"])
        group = data["replays"][str(hit["id"])]
        first = next(case for case in group if case in CASES and CASES[case][1] == 0)
        group[first]["status"] = 1
        with self.assertRaises(AssertionError):
            score(data)

    def test_coverage_counts_complete_comments(self):
        from activation.assertions.coverage_check import complete_comments, counts

        self.assertEqual(complete_comments("<!--<!-- -->"), 1)
        self.assertEqual(complete_comments("<!--><!--"), 0)
        self.assertEqual(complete_comments("a<!---->b<!---->c"), 2)
        self.assertEqual(
            counts(),
            {
                "generated": 597871,
                "multiple_openers": 105000,
                "multiple_comments": 1415,
            },
        )
