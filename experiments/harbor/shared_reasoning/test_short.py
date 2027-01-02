import io
import unittest
from contextlib import redirect_stdout

from shared_reasoning.run_placement import GUIDE, instruction
from shared_reasoning.run_source import assignments, short_guide
from shared_reasoning.second_pass import read
from shared_reasoning.short import exact, paired_rows, pairs, pool, report


class ShortTests(unittest.TestCase):
    def test_only_the_guide_changes(self):
        guide = short_guide()
        self.assertEqual(len(guide.split()), 86)
        for case, _, history, point, arm in assignments():
            if arm == "guided":
                args = case, history, point, arm
                full = instruction(*args, source=True)
                short = instruction(*args, source=True, guide=guide)
                self.assertTrue(full.endswith(GUIDE))
                self.assertEqual(full.removesuffix(GUIDE) + guide, short)

    def test_pool_collapses_only_the_stage(self):
        results = {
            ("paths", 0, "before"): {"root", "override"},
            ("paths", 0, "after"): {"root"},
            ("paths", 1, "after"): {"root"},
            ("move", 1, "after"): {"root"},
        }
        self.assertEqual(len(pool(results)), 4)
        self.assertEqual(len(exact(results)), 5)

    def test_matching_total_does_not_establish_retention(self):
        full = {("paths", 0, "before"): {"root"}}
        general = {("paths", 0, "before"): {"override"}}
        short = {("paths", 0, "before"): {"override"}}
        self.assertEqual(pairs(short, full), (0, 1, 0))
        self.assertEqual(
            (pool(full) - pool(general)) - pool(short), {("paths", 0, "root")}
        )

    def test_rejects_missing_or_changed_responses(self):
        for change in ("missing", "prompt", "duplicate", "guide"):
            with self.subTest(change=change):
                data = read("short.json.gz")
                rows = data["trials"]
                if change == "missing":
                    rows.pop()
                elif change == "duplicate":
                    rows[0] = rows[1]
                elif change == "guide":
                    data["guide"] = GUIDE
                else:
                    rows[0]["prompt"] = "different"
                with self.assertRaises(AssertionError):
                    paired_rows(data)

    def test_full_replay_preserves_prior_comparison(self):
        data = read("short.json.gz")
        self.assertEqual(len(data["trials"]), 72)
        for exclude, size in ((False, 72), (True, 68)):
            with redirect_stdout(io.StringIO()):
                hits = report(data, exclude_overflow=exclude)
            self.assertEqual(hits["short"].keys(), hits["full"].keys())
            self.assertEqual(hits["short"].keys(), hits["general"].keys())
            self.assertEqual(len(hits["short"]), size)
            if not exclude:
                self.assertEqual(len(exact(hits["general"])), 27)
                self.assertEqual(len(exact(hits["full"])), 27)
                self.assertEqual(len(pool(hits["general"])), 10)
                self.assertEqual(len(pool(hits["full"])), 12)
