"""Second implementation of the public contracts, independent of mutation logic."""

import unittest
from decimal import ROUND_HALF_UP, Decimal
from graphlib import CycleError, TopologicalSorter

from formal_bench.fixtures import inputs, observe, size, valid

# Exhaustive differences per seed, frozen before the model runs.
COUNTS = {
    "badge": (1, 1),
    "fare": (92, 431),
    "draft": (210, 472),
    "print": (8, 46),
    "aisle": (960, 1684),
    "folders": (4128, 4452),
}


def independent(case, s):
    if case == "badge":
        return {
            "new": "Queued",
            "picked": "Picking",
            "packed": "Ready",
            "sent": "Sent",
            "lost": "Investigate",
            "returned": "Returned",
        }[s[0]]
    if case == "fare":
        minutes, zone, discount = s
        starts = range(13, minutes + 1, 15)
        price = Decimal(min(425, sum(zone * 17 for _ in starts)))
        if discount:
            price *= Decimal("0.70")
        return int(price.quantize(Decimal(1), rounding=ROUND_HALF_UP))
    if case == "draft":
        draft, copy = [], []
        for op in s:
            if op == "cut":
                if draft:
                    draft.pop()
            elif op == "load":
                draft = copy.copy()
            elif op == "save":
                copy = draft.copy()
            else:
                draft.append(op)
        return ["".join(draft), "".join(copy)]
    if case == "print":
        sheets = "".join(c for c in s if c in ("A", "B"))
        n = 0
        for i, op in enumerate(s):
            if op != "send":
                continue
            prior = next(
                (c for c in reversed(s[:i]) if c in ("hold", "go", "boot")), None
            )
            waiting = sum(c in ("A", "B") for c in s[:i]) > n
            if prior != "hold" and waiting:
                n += 1
        return sheets[:n]
    if case == "aisle":
        bins = [[], []]
        for op in s:
            if op == "swap":
                bins.reverse()
            elif op == "drain":
                max(bins, key=len).clear()
            elif op != "count":
                shelf = bins[op == "putR"]
                if len(shelf) < 2:
                    shelf.append(1)
        return sum(map(len, bins))
    if case == "folders":
        # Validate whole proposed forest rather than walking the ancestor chain.
        links = {k: "-" for k in "ABC"}
        for x, y in s:
            proposed = links | {x: y}
            try:
                TopologicalSorter({k: [v] for k, v in proposed.items()}).prepare()
            except CycleError:
                continue
            links = proposed
        return "".join(links.values())
    raise KeyError(case)


class Audit(unittest.TestCase):
    def test_exhaustive_reference_and_mutations(self):
        for case, differences in COUNTS.items():
            with self.subTest(case=case):
                detected = [0, 0]
                seen = set()
                for seq in inputs(case):
                    seen.add(seq)
                    self.assertTrue(valid(case, list(seq)))
                    expected = independent(case, seq)
                    self.assertEqual(observe(case, 0, seq), expected, seq)
                    for i in (1, 2):
                        detected[i - 1] += int(observe(case, i, seq) != expected)
                self.assertEqual(len(seen), size(case))
                self.assertEqual(tuple(detected), differences)

    def test_reject_invalid_queries(self):
        for case, seq in [
            ("badge", []),
            ("print", ["boot"] * 7),
            ("draft", ["edit"]),
            ("aisle", ["putL", 0]),
            ("folders", ["AA"]),
            ("fare", [0, 1, True]),
        ]:
            self.assertFalse(valid(case, seq))
