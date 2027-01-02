"""Offline contract, delivery-checklist parser, and fault-separation tests for Experiment 4."""

import json
import lzma
import unittest

from activation.testing_guide.cases import (
    INSERT_BRIDGE,
    ROUTINE_SPECS,
    canonical_routine_plans,
    guide_text,
)
from activation.testing_guide.report import ARCHIVE, score
from activation.testing_guide.verifier import (
    calibrate_all_specs,
    validate_execution_plan,
)


class TestingGuideTests(unittest.TestCase):
    def test_surgical_guide_pairing_leaves_template_untouched(self):
        arm_a = guide_text("A")
        arm_b = guide_text("B")
        self.assertNotIn(INSERT_BRIDGE.strip(), arm_a)
        self.assertEqual(arm_b.count(INSERT_BRIDGE), 1)
        self.assertEqual(arm_b.replace(INSERT_BRIDGE, ""), arm_a)

    def test_delivery_checklist_parser_accepts_canonical_and_rejects_partial_only(self):
        for r_key in ROUTINE_SPECS:
            _, exec_md = canonical_routine_plans(r_key)
            res = validate_execution_plan(exec_md)
            self.assertTrue(res["ok"], res)
            self.assertFalse(res["standalone_model_misclassified"])

        # Misclassifying Quint as real_boundary is flagged
        _, sample_md = canonical_routine_plans("tag_crud")
        quint_real = sample_md.replace(
            '["bun","tests/tag_crud.test.ts"]',
            '["quint","run","spec.qnt"]',
        )
        res_quint = validate_execution_plan(quint_real)
        self.assertTrue(res_quint["ok"])
        self.assertTrue(res_quint["standalone_model_misclassified"])

        # Using partial_or_structural as sole required contributor proof is rejected by delivery-checklist.ts
        partial_only = sample_md.replace(
            "| real_boundary |",
            "| partial_or_structural |",
        )
        res_partial = validate_execution_plan(partial_only)
        self.assertFalse(res_partial["ok"])
        self.assertEqual(res_partial["code"], "required_proof_not_real_boundary")

    def test_all_five_specs_calibrate_naive_vs_witness_separation(self):
        calibrate_all_specs()

    def test_archive(self):
        data = json.loads(lzma.decompress(ARCHIVE.read_bytes()))
        summary = score(data, replay=False)
        self.assertEqual(summary["arms"]["A"]["deep_raw_detections"], "10/18")
        self.assertEqual(summary["arms"]["B"]["deep_raw_detections"], "14/18")
        self.assertEqual(summary["arms"]["A"]["routine_review_approvals"], "6/6")
        self.assertEqual(summary["arms"]["B"]["routine_review_approvals"], "6/6")
        self.assertEqual(summary["arms"]["B"]["routine_review_demands_formal_pbt"], 0)
        self.assertEqual(
            summary["raw_counts"]["lease_lock:zombie_after_unused_release"],
            {"A": 0, "B": 3},
        )


if __name__ == "__main__":
    unittest.main()
