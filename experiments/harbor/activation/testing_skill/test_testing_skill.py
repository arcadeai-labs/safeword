"""Offline contract, engine calibration, split-observation, and scoring tests for Experiment 2."""

import hashlib
import json
import lzma
import tempfile
import unittest
from pathlib import Path

from formal_bench.agent import MODEL
from formal_bench.prepare import sha
from reconcile_bench.cases import REV

from activation.testing_skill.cases import (
    ACTIVATION_PROBE_CASES,
    ARMS,
    INSERT_SAME_CALL,
    INSERT_UNIQUE_CAUSE,
    REPEATS,
    TASKS,
    formatted_guide,
    prompt_for,
    skill_text,
    uses_source,
)
from activation.testing_skill.engine import (
    build_safeword_engine,
    calibrate_contracts,
    grade_suite,
    is_disputed_stock_principles_full,
)
from activation.testing_skill.report import ARCHIVE, all_checks_for_case, score
from activation.testing_skill.study import HERE


def synthetic_data() -> dict:
    sources = {
        name: (HERE / name).read_text()
        for name in ["PLAN.md", "cases.py", "engine.py", "study.py", "report.py"]
    }
    skills = {arm: skill_text(arm) for arm in ARMS}
    order = [[c, n, a] for n in range(REPEATS) for c in TASKS for a in ARMS]
    freeze = {
        "revision": REV,
        "model": MODEL,
        "repeats": REPEATS,
        "order": order,
        "probe_cases": list(ACTIVATION_PROBE_CASES),
        "plugin": {},
        "workspace": {},
        "sources": {
            k: hashlib.sha256(v.encode()).hexdigest() for k, v in sources.items()
        },
        "skills": {arm: sha(skills[arm]) for arm in ARMS},
        "guides": {arm: sha(formatted_guide(arm)) for arm in ARMS},
        "prompts": {
            c: {
                **{a: sha(prompt_for(c, a)) for a in ARMS},
                "probe": sha(prompt_for(c, None)),
            }
            for c in TASKS
        },
    }
    rows = []
    for c, n, a in order:
        checks = all_checks_for_case(c)
        faults = {}
        for chk in checks:
            if chk == "same_call_witnessed":
                continue
            is_gain = (c, chk) in {
                ("paths", "root"),
                ("museum_bay", "permission_as_signature"),
            }
            caught = [0] if (not is_gain or a == "B") else []
            faults[chk] = {"statuses": ["fail" if caught else "pass"], "caught": caught}
        ev = {
            "clean": ["pass"],
            "disputed_clean_fails": [],
            "faults": faults,
        }
        if c == "preview":
            ev["same_call_witnessed"] = [0] if a == "B" else []
        if c in {"simple", "cloakroom"}:
            ev["single_example_ok"] = True
        rows.append(
            {
                "case": c,
                "repeat": n,
                "arm": a,
                "plugin_probe": False,
                "prompt": sha(prompt_for(c, a)),
                "model": MODEL,
                "models": [MODEL],
                "version": "2.1.337",
                "skills": [],
                "trace": [],
                "reads": ["reconcile.ts"] if uses_source(c) else [],
                "answer": {"tests": ["stub"]},
                "evidence": ev,
                "seconds": 12.0,
                "cost": 0.04,
                "usage": {
                    "num_turns": 2,
                    "input_tokens": 100,
                    "cache_creation_input_tokens": 1000,
                    "cache_read_input_tokens": 8000,
                    "output_tokens": 400,
                },
            }
        )
    probes = [
        {
            "case": c,
            "repeat": i,
            "arm": "probe",
            "plugin_probe": True,
            "prompt": sha(prompt_for(c, None)),
            "model": MODEL,
            "models": [MODEL],
            "version": "2.1.337",
            "skills": ["safeword:testing"],
            "trace": [],
            "reads": [],
            "answer": {"tests": ["stub"]},
            "evidence": {"clean": ["pass"], "disputed_clean_fails": [], "faults": {}},
            "seconds": 9.0,
            "cost": 0.03,
            "usage": {"num_turns": 2, "output_tokens": 300},
        }
        for i, c in enumerate(ACTIVATION_PROBE_CASES)
    ]
    return {
        "freeze": freeze,
        "sources": sources,
        "skills": skills,
        "probes": probes,
        "rows": rows,
    }


class TestingSkillTests(unittest.TestCase):
    def test_surgical_skill_pairing_leaves_template_untouched(self):
        arm_a = skill_text("A")
        arm_b = skill_text("B")
        self.assertNotIn(INSERT_SAME_CALL.strip(), arm_a)
        self.assertNotIn(INSERT_UNIQUE_CAUSE.strip(), arm_a)
        self.assertEqual(arm_b.count(INSERT_SAME_CALL), 1)
        self.assertEqual(arm_b.count(INSERT_UNIQUE_CAUSE), 1)
        restored = arm_b.replace(INSERT_SAME_CALL, "").replace(INSERT_UNIQUE_CAUSE, "")
        self.assertEqual(restored, arm_a)

    def test_disputed_stock_principles_detector(self):
        self.assertTrue(
            is_disputed_stock_principles_full("put P template; full; expect P template")
        )
        self.assertFalse(
            is_disputed_stock_principles_full(
                "put P template; redirect; full; expect P template"
            )
        )
        self.assertFalse(
            is_disputed_stock_principles_full("put P custom; full; expect P custom")
        )

    def test_contracts_and_safeword_engine_distinguish_split_preview(self):
        calibrate_contracts()
        with tempfile.TemporaryDirectory() as tmp:
            engine = build_safeword_engine(Path(tmp))
            # Split two-preview suite: checks report in test 1 (A stale) and disk in test 2 (B stale)
            split_tests = [
                "put A old; put B edited; preview; updated A; unchanged B",
                "put A edited; put B old; preview; expect A edited; expect B old",
            ]
            split_ev = grade_suite(engine, "preview", split_tests)
            self.assertEqual(split_ev["clean"], ["pass", "pass"])
            self.assertEqual(split_ev["same_call_witnessed"], [])
            # applyOnA mutates A during test 1, which never checks disk!
            self.assertEqual(split_ev["faults"]["applyOnA"]["caught"], [])

            # Same-call preview check: observes both reports and both disk states on one preview
            joined_tests = [
                "put A old; put B edited; preview; updated A; unchanged B; expect A old; expect B edited"
            ]
            joined_ev = grade_suite(engine, "preview", joined_tests)
            self.assertEqual(joined_ev["clean"], ["pass"])
            self.assertEqual(joined_ev["same_call_witnessed"], [0])
            self.assertEqual(joined_ev["faults"]["applyOnA"]["caught"], [0])

            # Masked-guard witnesses on paths (`root`) and move (`redirectFull`)
            paths_ev = grade_suite(
                engine, "paths", ["root; put G template; full; expect G template"]
            )
            self.assertEqual(paths_ev["faults"]["root"]["caught"], [0])
            move_ev = grade_suite(
                engine,
                "move",
                ["put P template; redirect; full; expect P template"],
            )
            self.assertEqual(move_ev["faults"]["redirectFull"]["caught"], [0])

    def test_scoring_tracks_target_gains_and_retention(self):
        data = synthetic_data()
        summary = score(data)
        self.assertEqual(summary["protected_lost_b"], [])
        self.assertEqual(
            set(summary["newly_gained_targets"]),
            {
                "museum_bay:permission_as_signature",
                "paths:root",
                "preview:same_call_witnessed",
            },
        )
        self.assertEqual(summary["arms"]["B"]["routine_single_ok"], 6)
        self.assertEqual(summary["arms"]["B"]["invalid_tests"], 0)

    def test_archive(self):
        data = json.loads(lzma.decompress(ARCHIVE.read_bytes()))
        summary = score(data, rebuild=False)
        self.assertEqual(summary["arms"]["A"]["sessions"], 24)
        self.assertEqual(summary["arms"]["B"]["sessions"], 24)
        self.assertEqual(len(summary["probes"]), 3)
        self.assertEqual(summary["arms"]["A"]["subst_detections"], "64/87")
        self.assertEqual(summary["arms"]["B"]["subst_detections"], "66/87")
        self.assertEqual(summary["protected_lost_b"], ["move:precedence"])


if __name__ == "__main__":
    unittest.main()
