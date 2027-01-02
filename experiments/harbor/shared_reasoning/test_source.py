import io
import unittest
from contextlib import redirect_stdout

from shared_reasoning.placement import ORIGINAL_SOURCE
from shared_reasoning.run_placement import POINTS, instruction
from shared_reasoning.run_source import assignments
from shared_reasoning.second_pass import ARMS, read
from shared_reasoning.source import NEW_SOURCE, compare, complete, contrast


class SourceTests(unittest.TestCase):
    def test_new_conditions_change_only_source_language(self):
        self.assertEqual(NEW_SOURCE, {"before", "after", "planning"})
        self.assertEqual(ORIGINAL_SOURCE, {"implementation"})
        tasks = list(assignments())
        self.assertEqual(len(tasks), 144)
        for case, _, history, point, arm in tasks:
            args = case, history, point, arm
            on = instruction(*args, source=True)
            off = instruction(*args, source=False)
            self.assertIn("Source extracts are available", on)
            self.assertNotIn("Source extracts are available", off)
            contract, tail = on.split(" Source extracts are available", 1)
            tail = tail.split("\n", 1)[1].replace(
                " Consult the supplied read-only source excerpts to check the behavior.",
                "",
            )
            self.assertEqual(contract + "\n" + tail, off)

    def test_compare_pairs_uses_exact_suite_and_total_hits(self):
        keys = [("move", n, "before", "general") for n in range(3)]
        on = dict(zip(keys, [{"a", "b"}, {"a"}, set()], strict=True))
        off = dict(zip(keys, [{"c"}, {"b"}, {"c"}], strict=True))
        self.assertEqual(contrast(on, off, "before", "general"), (1, 1, 1))
        self.assertEqual(contrast(on, off, "after", "general"), (0, 0, 0))
        off.pop(keys[2])
        with self.assertRaises(AssertionError):
            contrast(on, off, "before", "general")

    def test_original_reviews_cannot_substitute_for_opposite_condition(self):
        rows = read("placement.json.gz")["trials"]
        with self.assertRaises(AssertionError):
            complete(rows, [r for r in rows if r["step"] in POINTS])

    def test_original_histories_are_the_only_shared_sessions(self):
        old, new = read("placement.json.gz"), read("source.json.gz")
        self.assertEqual(len(new["trials"]), 144)
        for exclude, n in ((False, 18), (True, 17)):
            with redirect_stdout(io.StringIO()):
                first, second = compare(old, new, exclude_overflow=exclude)
            for point in POINTS:
                for arm in ARMS:
                    self.assertEqual(
                        sum(contrast(first.by_suite, second.by_suite, point, arm)), n
                    )
                    for summary in (first, second):
                        stats = summary.counts[point, arm]
                        self.assertEqual(stats["sessions"], n)
                        self.assertEqual(stats["controls_expanded"], 0)
