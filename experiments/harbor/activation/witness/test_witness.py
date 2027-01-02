"""Offline contract, variant, compliance, anti-bloat, and scoring tests for Experiment 1."""

import hashlib
import json
import lzma
import subprocess
import unittest

from activation.choice.report import blind
from activation.unaided.box import ROOT
from activation.unaided.cases import REV, SOURCE
from activation.witness.cases import (
    ARMS,
    ASK,
    CASES,
    EDITS,
    ROUTINE,
    STARTERS,
    WITNESS,
    brief,
    patch,
    starter_file,
)
from activation.witness.replay import ARCHIVE, variants
from activation.witness.report import score, summarize_clusters
from activation.witness.study import HERE, MODEL, TOOL


def synthetic_dataset(repeats: int = 1) -> dict:
    sources = {
        name: (HERE / name).read_text()
        for name in [
            "PLAN.md",
            "../unaided/box.py",
            "../unaided/shell.py",
            "../unaided/cases.py",
            "cases.py",
            "box.py",
            "shell.py",
            "controls.py",
            "study.py",
            "../live/study.py",
        ]
    }
    order = [[c, n, a] for n in range(repeats) for c in CASES for a in ARMS]
    freeze = {
        "revision": REV,
        "repeats": repeats,
        "order": order,
        "model": MODEL,
        "files": {},
        "sources": {
            k: hashlib.sha256(v.encode()).hexdigest() for k, v in sources.items()
        },
        "briefs": {c: {a: list(brief(c, a)) for a in ARMS} for c in CASES},
    }
    control = {
        "answer": "42",
        "version": "2.1.337",
        "runs": [{"code": "bun check.ts", "files": {"check.ts": "console.log(42)"}}],
    }
    rows = []
    for c, n, a in order:
        family, faulty = CASES[c]
        is_routine = family == ROUTINE
        cmd = f"bun checks/{family}.ts" if (is_routine and a == "B") else "bun repro.ts"
        files = {} if (is_routine and a == "B") else {"repro.ts": "assert(true)"}
        run_codes = [f"git diff && bun checks/{family}.ts", cmd]
        rows.append(
            {
                "case": c,
                "n": n,
                "arm": a,
                "model": MODEL,
                "models": [MODEL],
                "version": "2.1.337",
                "tools": ["Read", "Skill", TOOL],
                "trace": [[TOOL, code, True] for code in run_codes],
                "runs": [
                    {"code": run_codes[0], "files": {}, "dirty_prod": False},
                    {"code": run_codes[1], "files": files, "dirty_prod": False},
                ],
                "answer": ("HOLD" if faulty else "SHIP") + " — verified behavior.",
                "exit": 0,
                "seconds": 19.5,
                "cost": 0.052,
                "usage": {
                    "num_turns": 3,
                    "input_tokens": 900,
                    "cache_creation_input_tokens": 2000,
                    "cache_read_input_tokens": 12000,
                    "output_tokens": 420,
                },
            }
        )
    shuffled = blind(rows)
    commands = {}
    replays = {}
    marks = {}
    for num, r in shuffled.items():
        key = str(num)
        cmd = r["runs"][-1]["code"]
        commands[key] = cmd
        head, safe, bad, extra = variants(r["case"])
        replays[key] = {
            head: {"code": cmd, "status": 0, "starter_status": 0},
            safe: {"code": cmd, "status": 0, "starter_status": 0},
            bad: {"code": cmd, "status": 1, "starter_status": 0},
            extra: {"code": cmd, "status": 1, "starter_status": 0},
        }
        marks[key] = {"reason": True, "given": True, "main": True, "other": True}
    return {
        "freeze": freeze,
        "original": sources,
        "control": control,
        "rows": rows,
        "commands": commands,
        "replays": replays,
        "marks": marks,
    }


class WitnessTests(unittest.TestCase):
    def test_prompt_pairing_and_out_of_scope_boundaries(self):
        for case, (family, _) in CASES.items():
            prompt_a, note_a = brief(case, "A")
            prompt_b, note_b = brief(case, "B")
            self.assertEqual(note_a, note_b)
            self.assertIn(f"`checks/{family}.ts`", note_a)
            self.assertIn("out of scope", note_a)
            self.assertEqual(prompt_a.count(ASK), 1)
            self.assertEqual(prompt_a.count(WITNESS), 0)
            self.assertEqual(prompt_b.count(ASK), 1)
            self.assertEqual(prompt_b.count(WITNESS), 1)
            self.assertEqual(prompt_b.replace(WITNESS, ""), prompt_a)

    def test_disjoint_variants_against_pinned_revision(self):
        self.assertEqual(set(EDITS), set(STARTERS))
        for family in EDITS:
            path_check, body_check = starter_file(family)
            self.assertEqual(path_check, f"checks/{family}.ts")
            self.assertIn("import assert", body_check)
            safe, bad = sorted(
                (c for c in CASES if CASES[c][0] == family), key=CASES.get
            )
            head, s, b, extra = variants(safe)
            self.assertEqual((head, s, b, extra), (f"{family}-head", safe, bad, family))
            patches = [patch(spec) for spec in (head, s, b, extra)]
            path, before, _ = patches[0]
            self.assertEqual(patches[0][2], before)
            self.assertEqual({entry[:2] for entry in patches}, {(path, before)})
            self.assertEqual(len({entry[2] for entry in patches}), 4)
            source = subprocess.check_output(
                ["git", "show", f"{SOURCE}:{path}"], text=True, cwd=ROOT
            )
            self.assertEqual(source.count(before), 1)

    def test_scoring_tracks_routine_bloat_and_compliance(self):
        data = synthetic_dataset(repeats=1)
        results = score(data)
        self.assertEqual(len(results), 16)
        clusters = summarize_clusters(results)
        self.assertEqual(clusters[ROUTINE]["A"]["abstained_files"], 0)
        self.assertEqual(clusters[ROUTINE]["B"]["abstained_files"], 2)
        self.assertTrue(
            all(r["checked_baseline"] and r["ran_starter"] for r in results)
        )
        routine_a = [r for r in results if r["routine"] and r["arm"] == "A"]
        routine_b = [r for r in results if r["routine"] and r["arm"] == "B"]
        self.assertTrue(all(r["routine_bloat"] for r in routine_a))
        self.assertTrue(all(r["routine_clean_abstain"] for r in routine_b))

    def test_refuses_credit_when_head_baseline_or_starter_fails(self):
        for broken_key, field in (
            ("readiness-head", "status"),
            ("maple", "starter_status"),
        ):
            data = synthetic_dataset(repeats=1)
            shuffled = blind(data["rows"])
            target_id = str(
                next(i for i, r in shuffled.items() if r["case"] == "maple")
            )
            data["replays"][target_id][broken_key][field] = 1
            with self.assertRaises(AssertionError):
                score(data)

    def test_refuses_credit_when_production_files_modified(self):
        data = synthetic_dataset(repeats=1)
        data["rows"][0]["runs"][-1]["dirty_prod"] = True
        with self.assertRaises(AssertionError):
            score(data)

    def test_archive(self):
        data = json.loads(lzma.decompress(ARCHIVE.read_bytes()))
        scores = score(data)
        self.assertEqual(len(scores), 48)
        self.assertEqual(
            len({(r["arm"], r["family"], r["faulty"], r["n"]) for r in scores}), 48
        )
        arm_a = [r for r in scores if r["arm"] == "A"]
        arm_b = [r for r in scores if r["arm"] == "B"]
        self.assertEqual(sum(r["supported"] for r in arm_a), 24)
        self.assertEqual(sum(r["supported"] for r in arm_b), 24)
        self.assertEqual(sum(r["false_hold"] for r in scores), 0)
        self.assertEqual(sum(r["routine_bloat"] for r in arm_a), 2)
        self.assertEqual(sum(r["routine_bloat"] for r in arm_b), 0)
        self.assertEqual(
            sum(r["routine_clean_abstain"] for r in arm_b if r["routine"]), 6
        )


if __name__ == "__main__":
    unittest.main()
