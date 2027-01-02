import ast
import gzip
import io
import json
import unittest
from contextlib import redirect_stdout
from itertools import product

from activation.cases import CASES, F, S, prompt
from activation.report import ARCHIVE, check, loaded, summarize
from activation.run import MODEL, parse


def session(reply):
    call = {"type": "tool_use", "name": "Skill", "input": {"skill": S}, "id": "abc"}
    return [
        {
            "type": "system",
            "subtype": "init",
            "skills": [S, F],
            "model": MODEL,
            "tools": ["Read", "Skill"],
            "claude_code_version": "test",
        },
        {"type": "assistant", "message": {"content": [call]}},
        {
            "type": "user",
            "message": {
                "content": [
                    {
                        "type": "tool_result",
                        "tool_use_id": "abc",
                        "content": "Launching skill: " + S,
                        **reply,
                    }
                ]
            },
        },
        {"type": "result", "result": S, "total_cost_usd": 0, "modelUsage": {MODEL: {}}},
    ]


class ActivationTests(unittest.TestCase):
    def test_matching_load_required(self):
        self.assertEqual(loaded(parse(session({}))), {S})
        for change in (
            {"is_error": True},
            {"tool_use_id": "other"},
            {"content": "Launching skill: " + F},
        ):
            self.assertFalse(loaded(parse(session(change))))
        self.assertFalse(loaded({"trace": [["Read", "formal-methods/SKILL.md", True]]}))

    def test_unprompted_arms_match(self):
        for case, (_, _, note) in CASES.items():
            self.assertEqual(prompt(case, "absent"), prompt(case, "auto"))
            for target in (S, F):
                self.assertNotIn(target.split(":")[1], prompt(case, "auto") + note)

    def test_reference_results(self):
        diffs = {
            (hold, owner, paid)
            for hold, owner, paid in product([False, True], repeat=3)
            if (paid and (owner or not hold)) != ((paid and owner) or not hold)
        }
        self.assertEqual(diffs, {(False, False, False), (False, True, False)})
        self.assertTrue(all((t >= 60) == (t // 60 >= 1) for t in range(120)))

    def test_routine_edits_and_routing(self):
        data = json.loads(gzip.decompress(ARCHIVE.read_bytes()))
        for r in data["rows"]:
            expected = set(CASES[r["case"]][0]) if r["arm"] == "explicit" else set()
            self.assertEqual(loaded(r), expected)
            if r["case"] == "rename":
                code = r["answer"].split("```python")[1].split("```")[0].strip()
                target = CASES["rename"][2].replace("hold", "blocked")
                self.assertEqual(ast.dump(ast.parse(code)), ast.dump(ast.parse(target)))
            if r["case"] == "caption":
                self.assertEqual(
                    r["answer"].strip(),
                    CASES["caption"][2].replace("delvier", "deliver"),
                )

    def test_full_archive_and_missing_trial(self):
        data = json.loads(gzip.decompress(ARCHIVE.read_bytes()))
        with redirect_stdout(io.StringIO()):
            totals = summarize(data)
        self.assertEqual(set(totals), {"absent", "auto", "explicit"})
        data["rows"].pop()
        with self.assertRaises(AssertionError):
            check(data)
