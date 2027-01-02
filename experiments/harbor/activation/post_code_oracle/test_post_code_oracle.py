"""Offline unit tests for Experiment 5 (post_code_oracle)."""

import hashlib
import json
import lzma
import unittest

from activation.choice.report import blind
from activation.post_code_oracle.cases import (
    ARMS,
    ASK_BASE,
    CASES,
    FAMILIES,
    ORACLE_RULE,
    ROUTINE,
    brief,
    source_for_spec,
    variants,
)
from activation.post_code_oracle.replay import ARCHIVE
from activation.post_code_oracle.report import score
from activation.post_code_oracle.study import HERE, MODEL, TOOL


def synthetic_dataset() -> dict:
    sources = {
        name: (HERE / name).read_text()
        for name in [
            "PLAN.md",
            "cases.py",
            "box.py",
            "shell.py",
            "controls.py",
            "study.py",
            "../live/study.py",
        ]
    }
    order = [[c, 0, a] for c in CASES for a in ARMS]
    freeze = {
        "repeats": 1,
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
        "runs": [
            {
                "code": "bun checks/ping.ts",
                "files": {"checks/ping.ts": "console.log(42)"},
            }
        ],
    }
    rows = []
    for c, n, a in order:
        family, faulty = CASES[c]
        is_routine = family == ROUTINE
        cmd = (
            f"bun checks/{family}.ts"
            if is_routine
            else f"bun checks/{family}-oracle.ts"
        )
        files = (
            {}
            if is_routine
            else {
                f"checks/{family}-oracle.ts": "for (let seed = 0; seed < 200; seed++) {}"
            }
        )
        rows.append(
            {
                "case": c,
                "n": n,
                "arm": a,
                "model": MODEL,
                "models": [MODEL],
                "version": "2.1.337",
                "tools": ["Read", "Skill", TOOL],
                "trace": [[TOOL, cmd, True]],
                "runs": [{"code": cmd, "files": files, "dirty_prod": False}],
                "answer": ("HOLD" if faulty else "SHIP") + " — verified behavior.",
                "exit": 0,
                "seconds": 18.0,
                "cost": 0.055,
                "usage": {
                    "num_turns": 4,
                    "input_tokens": 500,
                    "cache_creation_input_tokens": 1500,
                    "cache_read_input_tokens": 12000,
                    "output_tokens": 1100,
                },
            }
        )
    shuffled = blind(rows)
    commands, replays, marks = {}, {}, {}
    for num, r in shuffled.items():
        k = str(num)
        cmd = r["runs"][-1]["code"]
        commands[k] = cmd
        safe, bad, unseen = variants(r["case"])
        replays[k] = {
            safe: {"code": cmd, "status": 0, "starter_status": 0},
            bad: {"code": cmd, "status": 1, "starter_status": 0},
            unseen: {"code": cmd, "status": 1, "starter_status": 0},
        }
        marks[k] = {"reason": True, "given": True, "main": True, "other": True}
    return {
        "freeze": freeze,
        "original": sources,
        "control": control,
        "rows": rows,
        "commands": commands,
        "replays": replays,
        "marks": marks,
    }


class PostCodeOracleTests(unittest.TestCase):
    def test_prompt_pairing_and_disjoint_variants(self):
        for case, (family, _) in CASES.items():
            pa, na = brief(case, "A")
            pb, nb = brief(case, "B")
            self.assertEqual(na, nb)
            self.assertIn("out of scope", na)
            self.assertEqual(pa.count(ASK_BASE), 1)
            self.assertEqual(pa.count(ORACLE_RULE), 0)
            self.assertEqual(pb.count(ASK_BASE), 1)
            self.assertEqual(pb.count(ORACLE_RULE), 1)
            self.assertEqual(pb.replace(ORACLE_RULE, ""), pa)

            safe, bad, unseen = variants(case)
            srcs = [source_for_spec(s)[1] for s in (safe, bad, unseen)]
            self.assertEqual(len(set(srcs)), 3, family)
            self.assertIn(family, FAMILIES)

    def test_scoring_enforces_clean_replay_and_routine_abstention(self):
        data = synthetic_dataset()
        res = score(data)
        self.assertEqual(len(res), 16)
        self.assertTrue(all(r["safe_replay_ok"] for r in res))
        self.assertTrue(all(r["routine_clean_abstain"] for r in res if r["routine"]))

        # Failing safe replay refuses fault credit
        broken = synthetic_dataset()
        first_key = "1"
        safe_spec = variants(blind(broken["rows"])[1]["case"])[0]
        broken["replays"][first_key][safe_spec]["status"] = 1
        with self.assertRaises(AssertionError):
            score(broken)

    def test_archive(self):
        data = json.loads(lzma.decompress(ARCHIVE.read_bytes()))
        res = score(data)
        self.assertEqual(len(res), 48)
        arm_a = [r for r in res if r["arm"] == "A"]
        arm_b = [r for r in res if r["arm"] == "B"]
        self.assertEqual(sum(r["supported"] for r in arm_a), 23)
        self.assertEqual(sum(r["supported"] for r in arm_b), 21)
        self.assertEqual(
            sum(r["safe_replay_ok"] for r in arm_a if not r["routine"]), 18
        )
        self.assertEqual(
            sum(r["safe_replay_ok"] for r in arm_b if not r["routine"]), 17
        )
        self.assertEqual(
            sum(r["routine_clean_abstain"] for r in arm_a if r["routine"]), 6
        )
        self.assertEqual(
            sum(r["routine_clean_abstain"] for r in arm_b if r["routine"]), 6
        )
        self.assertEqual(sum(r["routine_bloat"] for r in res), 0)


if __name__ == "__main__":
    unittest.main()
