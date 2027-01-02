import gzip
import io
import json
import unittest
from contextlib import redirect_stdout

from activation.additive.report import HERE, outcome, proposal, summarize
from activation.additive.trial import inputs, originals


class AdditiveTests(unittest.TestCase):
    def test_matched_public_material_and_single_limit(self):
        saved = originals()
        self.assertEqual(len(saved), 21)
        for (c, _), prior in saved.items():
            standard, note = inputs(prior, "ordinary")
            guided, other = inputs(prior, "guided")
            self.assertEqual(note, other)
            self.assertTrue(guided.endswith(standard))
            self.assertEqual(guided == standard, c == "single")
            self.assertNotIn("safeword:", standard)
            self.assertNotIn('"variants"', note)

    def test_one_or_none(self):
        self.assertEqual(proposal('{"tests":[]}'), [])
        self.assertEqual(proposal('```json\n{"tests":["a"]}\n```'), ["a"])
        for text in (
            '{"tests":["a","b"]}',
            '{"tests":[2]}',
            '{"tests":[]} extra',
            "{}",
        ):
            self.assertIsNone(proposal(text))

    def test_preserve_original_detections_and_reject_clean_failures(self):
        def entry(test, status, variants):
            return {
                "case": "layout",
                "answer": json.dumps({"tests": [test]}),
                "evidence": [{"clean": status, "variants": variants}],
            }

        prior = entry("first", "pass", {"old": "fail", "new": "pass"})
        for status, expected in (
            ("pass", {"new"}),
            ("fail", set()),
            ("invalid", set()),
        ):
            review = entry("second", status, {"old": "fail", "new": "fail"})
            self.assertEqual(outcome(prior, review), (status, expected))
        self.assertEqual(outcome(prior, prior), ("duplicate", set()))
        self.assertEqual(
            outcome({**prior, "case": "single"}, prior), ("expanded", set())
        )

    def test_replay_and_reject_missing_pair(self):
        data = json.loads(gzip.decompress((HERE / "additive.json.gz").read_bytes()))
        with redirect_stdout(io.StringIO()):
            results = summarize(data)
            for arm in ("guided", "ordinary"):
                self.assertEqual(results["main", arm][1].total(), 26)
                self.assertEqual(results["calibration", arm][1].total(), 25)
            data["rows"].pop()
            with self.assertRaises(AssertionError):
                summarize(data)
