import unittest

from shared_reasoning.requirement_probe import (
    FIELDS,
    cases,
    example,
    masks,
    model,
    paired_cases,
    witnessed,
)


class PreviewRequirements(unittest.TestCase):
    def test_all_nonempty_assertions_and_wrong_outcomes(self):
        self.assertEqual(len(set(masks())), 15)
        counts = model()
        self.assertEqual(sum(counts[k, "trials"] for k in range(1, 5)), 225)
        self.assertEqual(
            [counts[k, "accepted_bad"] for k in range(1, 5)], [28, 18, 4, 0]
        )

    def test_either_workflow_can_be_the_edited_one(self):
        table = dict(cases())
        self.assertEqual(len(table), 60)
        for test, fields in table.items():
            self.assertEqual(witnessed(test), fields == FIELDS, test)

    def test_legitimate_alternative_order_and_setup(self):
        test = "put B old; put A changed; enable; preview; expect A changed; updated B; unchanged A; expect B old"
        self.assertTrue(witnessed(test))
        self.assertFalse(witnessed(test.replace("enable", "disable")))
        self.assertFalse(witnessed(test.replace("changed", "current")))
        self.assertFalse(witnessed(test + "; upgrade"))

    def test_repair_cannot_stand_in_for_observing_the_result(self):
        report = example("A", "edited", {"reportA", "reportB"})
        self.assertFalse(
            witnessed(report + "; put A old; expect A old; expect B edited")
        )
        self.assertTrue(
            witnessed(report + "; expect A old; put A old; expect B edited")
        )

    def test_do_not_pool_across_two_previews(self):
        table = dict(paired_cases())
        self.assertEqual(len(table), 216)
        self.assertEqual(sum(a | b == FIELDS for a, b in table.values()), 70)
        self.assertEqual(sum(witnessed(t) for t in table), 20)
        for test, sets in table.items():
            self.assertLessEqual(len(test.split(";")), 12)
            self.assertEqual(witnessed(test), FIELDS in sets, test)
