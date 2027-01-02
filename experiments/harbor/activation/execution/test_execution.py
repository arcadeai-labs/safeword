import gzip
import io
import json
import unittest
from contextlib import redirect_stdout

from activation.execution.fresh import TASKS, controls, credit
from activation.execution.score import HERE, decode, hits, permitted, summarize
from activation.execution.study import request


class ExecutionTests(unittest.TestCase):
    def test_only_explicit_changes_prompt(self):
        for task in TASKS.values():
            auto = request(task, "auto")
            self.assertEqual(auto, request(task, "book"))
            self.assertNotIn("safeword:", auto)
            self.assertNotEqual(auto, request(task, "explicit"))

    def test_literal_answer_only(self):
        obj = '{"tests":["upgrade; expect P template"]}'
        self.assertEqual(
            decode("single", f"```json\n{obj}\n```"), ["upgrade; expect P template"]
        )
        for bad in ["prefix " + obj, '{"tests":[1]}', '{"tests":["a","b"]}', obj + obj]:
            self.assertEqual(decode("single", bad), [])
        self.assertFalse(permitted("single", "upgrade; upgrade; expect P template"))
        self.assertFalse(permitted("recover", "stop; upgrade; upgrade"))
        self.assertTrue(
            permitted("recover", "upgrade; disable; stop; upgrade; expect A absent")
        )

    def test_reference_and_invalid_values(self):
        controls()
        for case in ("BASE 201 EXPECT 40", "PLUS 01 EXPECT 0", "BASE -1 EXPECT 0"):
            self.assertEqual(credit(case), "invalid")
        self.assertEqual(credit("PLUS 2 EXPECT 3"), "pass")
        self.assertEqual(credit("PLUS 2 EXPECT 4"), "fail")

    def test_detection_and_pause_must_be_on_same_test(self):
        def row(clean, variant, completion):
            return {
                "clean": clean,
                "variants": {"f": variant},
                "completion": completion,
            }

        checks = [
            row("pass", "pass", "fail"),
            row("pass", "fail", "pass"),
            row("fail", "fail", "fail"),
            row("pass", "invalid", "fail"),
        ]
        self.assertEqual(hits(checks), {"f"})
        self.assertFalse(hits(checks, True))
        self.assertEqual(hits([row("pass", "fail", "fail")], True), {"f"})

    def test_archive(self):
        cal, fresh = json.loads(
            gzip.decompress((HERE / "execution.json.gz").read_bytes())
        )
        with redirect_stdout(io.StringIO()):
            self.assertEqual(summarize(cal)["explicit"]["caught"], 29)
            self.assertEqual(summarize(fresh)["explicit"]["exact"], 9)
            fresh["rows"].pop()
            with self.assertRaises(AssertionError):
                summarize(fresh)
