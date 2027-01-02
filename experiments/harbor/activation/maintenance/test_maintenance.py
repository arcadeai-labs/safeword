import gzip
import io
import json
import unittest
from contextlib import redirect_stdout

from activation.cases import S
from activation.maintenance.checks import eligible, hits, proposal
from activation.maintenance.fixtures import FACTORS, TASKS
from activation.maintenance.report import ARCHIVE, outcome, report, verify
from activation.maintenance.study import ARMS, inputs
from activation.mapping.study import MAPPING


class MaintenanceTests(unittest.TestCase):
    def test_equal_inputs_except_treatments(self):
        for c in TASKS:
            prompts, notes = zip(*(inputs(c, a) for a in ARMS), strict=True)
            self.assertEqual(len(set(notes)), 1)
            if c == "limit":
                self.assertEqual(len(set(prompts)), 1)
                continue
            a, b, combined, mapping = prompts
            self.assertEqual(mapping, MAPPING + a)
            self.assertIn(S, b)
            self.assertNotIn(S, a)
            self.assertEqual(combined, b.removesuffix(a) + mapping)
            for fault in FACTORS[c]:
                if fault not in ("root", "preview", "precedence", "cleanup", "stale"):
                    self.assertNotIn(fault, notes[0])

    def test_abstention_and_malformed_replies_differ(self):
        answer = '{"test":"","why":"one check only"}'
        self.assertEqual(proposal(answer), "")
        self.assertEqual(proposal("```json\n" + answer + "\n```"), "")
        for invalid in (
            "",
            answer + answer,
            "draft " + answer,
            '{"test":["full"],"why":"x"}',
        ):
            self.assertIsNone(proposal(invalid))

    def test_only_credit_the_requested_execution(self):
        obs = {
            "clean": {"status": "pass"},
            "faults": {"k": {"status": "fail"}, "unavailable": {"status": "invalid"}},
        }
        self.assertEqual(hits(obs), {"k"})
        self.assertFalse(hits({**obs, "clean": {"status": "fail"}}))
        test = "stop; expect B absent; put A changed; upgrade; expect B current"
        for status in ("invalid", "pass", "fail"):
            evidence = {**obs, "completion": {"status": status}}
            self.assertEqual(
                eligible("retry", test, evidence) == "pass", status == "fail"
            )
        self.assertEqual(eligible("retry", test + "; upgrade", obs), "operation")
        self.assertEqual(
            eligible("retry", "stop; expect B absent; upgrade", obs), "unobserved"
        )
        self.assertEqual(
            eligible("preview", "preview; removed A", obs), "incomplete preview"
        )
        self.assertEqual(
            eligible("preview", "preview; removed A; expect A old", obs), "pass"
        )

    def test_originals_excluded_and_controls_retained(self):
        data = json.loads(gzip.decompress(ARCHIVE.read_bytes()))
        prior = verify(data)
        self.assertEqual(sum(map(len, prior.values())), 5)
        for row in data["rows"]:
            _, raw, qualified = outcome(row, data["tables"], prior)
            self.assertTrue(qualified <= raw)
            self.assertFalse(raw & prior[row["case"]])
        with redirect_stdout(io.StringIO()):
            result = report(data)
            self.assertEqual([result[a][0]["gain"] for a in ARMS], [19, 18, 19, 18])
            self.assertEqual(
                [sum(n >= 2 for n in result[a][1].values()) for a in ARMS], [6, 6, 7, 6]
            )
            for c, extra, by_task in result.values():
                self.assertEqual(c["control abstain"], 3)
                self.assertEqual(c["gain"], extra.total())
                self.assertEqual(c["gain"], by_task.total())
            data["rows"].pop()
            with self.assertRaises(AssertionError):
                verify(data)
