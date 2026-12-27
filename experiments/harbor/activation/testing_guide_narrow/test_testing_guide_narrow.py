"""Offline contract, template placeholder, and fault-separation tests for Experiment 4b."""

import json
import lzma
import unittest

from activation.testing_guide_narrow.cases import (
    INSERT_NARROW_BRIDGE,
    ROUTINE_SPECS,
    canonical_routine_plans,
    guide_text,
)
from activation.testing_guide_narrow.report import ARCHIVE, score
from activation.testing_guide_narrow.study import fixed_exec_template
from activation.testing_guide_narrow.verifier import (
    calibrate_all_specs,
    validate_execution_plan,
)


class TestingGuideNarrowTests(unittest.TestCase):
    def test_surgical_guide_pairing_and_fixed_template_enums(self):
        arm_a = guide_text("A")
        arm_b = guide_text("B")
        self.assertNotIn(INSERT_NARROW_BRIDGE.strip(), arm_a)
        self.assertEqual(arm_b.count(INSERT_NARROW_BRIDGE), 1)
        self.assertEqual(arm_b.replace(INSERT_NARROW_BRIDGE, ""), arm_a)

        tmpl = fixed_exec_template()
        self.assertIn("[real_boundary | partial_or_structural]", tmpl)
        self.assertIn("[current_required | compatible_earlier_allowed]", tmpl)

    def test_canonical_stateful_crud_plans_pass_contract(self):
        for r_key in ROUTINE_SPECS:
            _, exec_md = canonical_routine_plans(r_key)
            res = validate_execution_plan(exec_md)
            self.assertTrue(res["ok"], res)

    def test_all_five_specs_calibrate_naive_vs_witness_separation(self):
        calibrate_all_specs()

    def test_archive(self):
        data = json.loads(lzma.decompress(ARCHIVE.read_bytes()))
        summary = score(data, replay=False)
        self.assertEqual(summary["arms"]["A"]["routine_author_actual_code_loops"], 0)
        self.assertEqual(summary["arms"]["B"]["routine_author_actual_code_loops"], 0)
        self.assertEqual(summary["arms"]["A"]["routine_review_approvals"], "6/6")
        self.assertEqual(summary["arms"]["B"]["routine_review_approvals"], "6/6")
        self.assertEqual(summary["arms"]["A"]["deep_raw_detections"], "13/18")
        self.assertEqual(summary["arms"]["B"]["deep_raw_detections"], "13/18")
        self.assertEqual(summary["arms"]["B"]["deep_seeds_ge_2_of_3_raw"], "6/6")


if __name__ == "__main__":
    unittest.main()
